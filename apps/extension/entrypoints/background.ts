import { cleanGoalText, pairingUrl, randomId } from 'web/rtc';
import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { appendEvents, LOG_KEY, type LogEvent } from '../src/shared/log';
import {
  EMPTY_TAB,
  GOAL_SOURCES,
  type BgReplies,
  type BgRequest,
  type GoalSource,
  type PressSource,
  type RankBody,
  type RankReply,
  type TabState,
} from '../src/shared/messages';
import { nextLink, normalizePhoneStatus, PHONE_KEY, PHONE_OFF, type OffscreenRequest, type PhoneLink, type PhoneStatus } from '../src/shared/phone';
import { readRanking } from '../src/shared/predict';
import { isExcluded, type Settings } from '../src/shared/settings';
import { loadSettings, readLog, saveSettings, toTab, watchSettings } from '../src/shared/store';

const RANK_TIMEOUT_MS = 10_000;
const LOG_WRITE_MS = 1000;

async function rank(body: RankBody, senderUrl: string | undefined): Promise<RankReply> {
  const s = await loadSettings();
  if (!s.ai) return { ok: false, reason: 'off' };
  let pageHost = body.host;
  try {
    if (senderUrl) pageHost = new URL(senderUrl).hostname;
  } catch {
    // keep the host the page reported
  }
  if (isExcluded(pageHost, s.exclusions) || isExcluded(body.host, s.exclusions)) return { ok: false, reason: 'off' };
  const t0 = performance.now();
  let res: Response;
  try {
    res = await fetch(`${s.apiBase}/api/rank`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(RANK_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: 'offline' };
  }
  if (res.status === 429) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, reason: j?.error === 'budget' ? 'budget' : 'rate' };
  }
  if (!res.ok) return { ok: false, reason: 'error' };
  const json = (await res.json().catch(() => null)) as { status?: unknown } | null;
  const ranking = readRanking(json, body.cands.map((c) => c.idx));
  if (ranking) return { ok: true, ranking, ms: Math.round(performance.now() - t0) };
  return { ok: false, reason: json && typeof json.status === 'string' && json.status !== 'ok' ? 'model' : 'error' };
}

/**
 * The log is kept in memory while the worker lives and written back at most once a second. All log
 * operations go through one queue so appends, flushes and clears never interleave.
 */
let logCache: LogEvent[] | null = null;
let logTimer: ReturnType<typeof setTimeout> | undefined;
let logQueue: Promise<unknown> = Promise.resolve();

function queued<T>(job: () => Promise<T>): Promise<T> {
  const next = logQueue.then(job, job);
  logQueue = next.catch(() => undefined);
  return next;
}

async function writeLog(): Promise<void> {
  clearTimeout(logTimer);
  logTimer = undefined;
  if (logCache) await browser.storage.local.set({ [LOG_KEY]: logCache });
}

function appendLog(events: LogEvent[]): Promise<void> {
  return queued(async () => {
    logCache ??= await readLog();
    logCache = appendEvents(logCache, events);
    clearTimeout(logTimer);
    logTimer = setTimeout(() => void queued(writeLog), LOG_WRITE_MS);
  });
}

const flushLog = (): Promise<void> => queued(writeLog);

function clearLog(): Promise<void> {
  return queued(async () => {
    clearTimeout(logTimer);
    logTimer = undefined;
    logCache = [];
    await browser.storage.local.remove(LOG_KEY);
  });
}

const tabKey = (id: number) => `tab:${id}`;

async function tabState(id: number | undefined): Promise<TabState> {
  if (id === undefined) return { ...EMPTY_TAB };
  const got = await browser.storage.session.get(tabKey(id));
  return { ...EMPTY_TAB, ...((got[tabKey(id)] as Partial<TabState> | undefined) ?? {}) };
}

async function updateTab(id: number | undefined, patch: Partial<TabState>): Promise<TabState> {
  const next = { ...(await tabState(id)), ...patch };
  if (id !== undefined) await browser.storage.session.set({ [tabKey(id)]: next });
  return next;
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id;
}

async function toggle(tabId: number | undefined): Promise<{ active: boolean } | null> {
  const id = tabId ?? (await activeTabId());
  if (id === undefined) return null;
  const want = !(await tabState(id)).active;
  const status = await toTab(id, { type: 'set-active', active: want });
  if (!status) return null;
  await updateTab(id, { active: status.active });
  return { active: status.active };
}

// ---------- phone switch ----------

const OFFSCREEN_PATH = '/offscreen.html';
let creatingOffscreen: Promise<void> | null = null;

async function hasOffscreen(): Promise<boolean> {
  const contexts = await browser.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT' as Browser.runtime.ContextType],
    documentUrls: [browser.runtime.getURL(OFFSCREEN_PATH)],
  });
  return contexts.length > 0;
}

/** The offscreen document owns the WebRTC peer, so the link outlives pages and this worker's naps. */
async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  creatingOffscreen ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: ['WEB_RTC' as Browser.offscreen.Reason],
      justification: 'Keeps the phone switch connected while pages load and change.',
    })
    .finally(() => {
      creatingOffscreen = null;
    });
  await creatingOffscreen;
}

function toOffscreen(msg: OffscreenRequest): Promise<unknown> {
  return browser.runtime.sendMessage(msg).catch(() => null);
}

async function readPhone(): Promise<PhoneStatus> {
  const got = await browser.storage.session.get(PHONE_KEY);
  return normalizePhoneStatus(got[PHONE_KEY]);
}

/** Tabs where Halfnod is on: they hear when the phone drops or comes back. */
async function activeHalfnodTabs(): Promise<number[]> {
  const all = await browser.storage.session.get(null);
  return Object.entries(all)
    .filter(([k, v]) => k.startsWith('tab:') && (v as Partial<TabState> | undefined)?.active === true)
    .map(([k]) => Number(k.slice(4)))
    .filter((id) => Number.isInteger(id));
}

let phoneQueue: Promise<unknown> = Promise.resolve();

/** Stores the link status and tells pages when the phone connects, drops or is unpaired. */
function setPhone(next: Omit<PhoneStatus, 'link'>): Promise<void> {
  const job = phoneQueue.then(async () => {
    const prev = await readPhone();
    const link: PhoneLink = nextLink(prev.link, next.state);
    await browser.storage.session.set({ [PHONE_KEY]: { ...next, link } satisfies PhoneStatus });
    if (link === prev.link) return;
    for (const id of await activeHalfnodTabs()) void toTab(id, { type: 'phone', link });
  });
  phoneQueue = job.catch(() => undefined);
  return job;
}

async function startPhone(s: Settings): Promise<void> {
  if (!s.phoneRoom) return;
  if ((await readPhone()).state === 'off') await setPhone({ ...PHONE_OFF, state: 'waiting' });
  await ensureOffscreen();
  await toOffscreen({ target: 'offscreen', type: 'phone-start', room: s.phoneRoom, base: s.apiBase });
}

async function pairPhone(): Promise<BgReplies['phone-pair']> {
  let s = await loadSettings();
  if (!s.phoneRoom) s = await saveSettings({ phoneRoom: randomId() });
  const room = s.phoneRoom as string;
  await startPhone(s);
  return { room, url: pairingUrl(s.apiBase, room) };
}

async function unpairPhone(): Promise<void> {
  if (await hasOffscreen()) {
    await toOffscreen({ target: 'offscreen', type: 'phone-stop', unpair: true });
    await browser.offscreen.closeDocument().catch(() => undefined);
  }
  await saveSettings({ phoneRoom: null });
  await setPhone({ ...PHONE_OFF });
}

/**
 * A phone press goes to the tab in front. On a tab where Halfnod is off, the press turns it on
 * (a phone-only user has no other way to), without selecting anything.
 */
async function phonePress(tPress: number, src: PressSource | undefined, lagMs: number | undefined): Promise<BgReplies['press']> {
  const id = await activeTabId();
  if (id === undefined) return { delivered: false };
  const reply = await toTab(id, { type: 'press', tPress, src, lagMs });
  if (reply?.ok) return { delivered: true };
  if (reply && src === 'phone') {
    const status = await toTab(id, { type: 'set-active', active: true });
    if (status?.active) {
      await updateTab(id, { active: true });
      return { delivered: false, activated: true };
    }
  }
  return { delivered: false };
}

/**
 * A goal for a tab: the page ranks again with it at once. A goal said on the phone goes to the tab in
 * front and turns Halfnod on there, as a phone press does. A tab without the content script (a browser
 * page, or one still loading) keeps the goal for when it is ready.
 */
async function setTabGoal(raw: string | null, src: GoalSource, tabId: number | undefined): Promise<BgReplies['goal']> {
  const text = raw === null ? null : cleanGoalText(raw);
  if (raw !== null && text === null) return { delivered: false };
  const source: GoalSource = GOAL_SOURCES.includes(src) ? src : 'popup';
  const id = tabId ?? (await activeTabId());
  if (id === undefined) return { delivered: false };
  const reply = await toTab(id, { type: 'goal', text, src: source });
  if (!reply) {
    await updateTab(id, { goal: text, goalSource: text ? source : null });
    return { delivered: false };
  }
  if (!reply.active && source === 'voice' && text) {
    const status = await toTab(id, { type: 'set-active', active: true });
    if (status?.active) {
      await updateTab(id, { active: true });
      return { delivered: true, activated: true };
    }
  }
  return { delivered: true };
}

async function fontBase64(weight: number): Promise<string | null> {
  const w = weight >= 600 ? 700 : 400;
  try {
    const res = await fetch(browser.runtime.getURL(`/fonts/atkinson-hyperlegible-next-latin-${w}-normal.woff2` as '/'));
    const bytes = new Uint8Array(await res.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  } catch {
    return null;
  }
}

async function handle(msg: BgRequest, tabId: number | undefined, url: string | undefined): Promise<BgReplies[BgRequest['type']]> {
  switch (msg.type) {
    case 'rank':
      return rank(msg.body, url);
    case 'log':
      await appendLog(msg.events);
      return { ok: true };
    case 'log-flush':
      await flushLog();
      return { ok: true };
    case 'log-clear':
      await clearLog();
      return { ok: true };
    case 'tab-state':
      return tabState(tabId);
    case 'tab-update':
      return updateTab(tabId, msg.patch);
    case 'toggle':
      return toggle(msg.tabId ?? tabId);
    case 'press':
      // Switch presses from outside the page (the phone switch) go to the active tab.
      return phonePress(msg.tPress, msg.src, msg.lagMs);
    case 'goal':
      return setTabGoal(typeof msg.text === 'string' ? msg.text : null, msg.src, msg.tabId);
    case 'font': {
      const base64 = await fontBase64(msg.weight);
      return base64 ? { base64 } : null;
    }
    case 'phone-pair':
      return pairPhone();
    case 'phone-unpair':
      await unpairPhone();
      return { ok: true };
    case 'phone-config': {
      const s = await loadSettings();
      return s.phoneRoom ? { room: s.phoneRoom, base: s.apiBase } : null;
    }
    case 'phone-link':
      return (await readPhone()).link;
    case 'phone-status': {
      // A stopped host that is no longer paired is simply off.
      const s = await loadSettings();
      await setPhone(s.phoneRoom ? normalizePhoneStatus(msg.status) : { ...PHONE_OFF });
      return { ok: true };
    }
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((msg: BgRequest, sender, sendResponse) => {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return false;
    handle(msg, sender.tab?.id, sender.tab?.url ?? sender.url).then(sendResponse, () => sendResponse(null));
    return true;
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command === 'toggle-halfnod') void toggle(tab?.id);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void browser.storage.session.remove(tabKey(tabId));
  });

  // A paired phone reconnects by itself: after a browser restart, an update, or a new API address.
  void loadSettings().then(startPhone);
  watchSettings((s) => void startPhone(s));
});
