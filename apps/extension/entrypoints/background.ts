import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { appendEvents, LOG_KEY, type LogEvent } from '../src/shared/log';
import { EMPTY_TAB, type BgReplies, type BgRequest, type RankBody, type RankReply, type TabState } from '../src/shared/messages';
import { readRanking } from '../src/shared/predict';
import { isExcluded } from '../src/shared/settings';
import { loadSettings, readLog, toTab } from '../src/shared/store';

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
  const ranking = readRanking(await res.json().catch(() => null), body.cands.map((c) => c.idx));
  return ranking ? { ok: true, ranking, ms: Math.round(performance.now() - t0) } : { ok: false, reason: 'error' };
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
    case 'press': {
      // Switch presses from outside the page (the phone switch) go to the active tab.
      const id = await activeTabId();
      const reply = id === undefined ? null : await toTab(id, { type: 'press', tPress: msg.tPress });
      return { delivered: Boolean(reply?.ok) };
    }
    case 'font': {
      const base64 = await fontBase64(msg.weight);
      return base64 ? { base64 } : null;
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
});
