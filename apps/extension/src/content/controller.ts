import {
  COMMAND,
  SOMETHING_ELSE_ID,
  createScanner,
  type El,
  type LlmRanking,
  type Op,
  type ScanItem,
  type ScanState,
  type Scanner,
} from '@halfnod/engine';
import type { AiState, ContentStatus, GoalSource, PressSource, RankBody, RankReply, TabState } from '../shared/messages';
import { PHONE_DOWN_TEXT, type PhoneLink } from '../shared/phone';
import { blend, localPredict, rankBody, remotePredict } from '../shared/predict';
import { isExcluded, type Settings } from '../shared/settings';
import { perform, readValue } from './actions';
import { harvest, signature, type Harvested } from './harvest';
import { isEditableTarget } from './input';
import {
  ITEM,
  actionRepr,
  buildDeck,
  chipItems,
  completions,
  deckItems,
  fieldName,
  goalMenuItems,
  goalValues,
  halfnodMenu,
  keyboardItems,
  listenItems,
  opFor,
  optionItems,
  pageTreeItems,
  profileValues,
  rowColMenu,
  rowItems,
  treeMenu,
  valueCards,
  valueItems,
  vocabulary,
  type DeckCard,
  type PlanStep,
  type Region,
  type ValueCardOptions,
} from './menus';
import { createOverlay, type Overlay } from './overlay';
import { renderMarks, renderPanel, type FlowKind, type Mark, type PanelView } from './render';
import type { SessionLog } from './session-log';
import { settle } from './settle';
import { createStepScanner, type SteppedScanner } from './step-scanner';

export interface ControllerDeps {
  doc: Document;
  settings: Settings;
  tab: TabState;
  sendRank(body: RankBody): Promise<RankReply | null>;
  updateTab(patch: Partial<TabState>): void;
  loadFonts(): void;
  log: SessionLog;
  /** Whether a phone is paired and connected, asked when Halfnod turns on (pages only hear about changes). */
  phoneLink?(): Promise<PhoneLink | null>;
}

export interface Controller {
  isActive(): boolean;
  activate(): void;
  deactivate(): void;
  toggle(): void;
  /** A press at time t on the performance.now() clock; `from` marks presses from the phone switch. */
  press(t: number, from?: { src: PressSource; lagMs?: number }): void;
  /** The phone switch connected, dropped (scanning pauses until the next press) or was unpaired. */
  phone(link: PhoneLink): void;
  /** A new goal (null clears it), said on the phone or entered in the popup; works while Halfnod is off too. */
  goal(text: string | null, src: GoalSource): void;
  next(t: number): void;
  back(): void;
  /** Should this key event reach the page even though Halfnod is on? */
  passThrough(target: EventTarget | null): boolean;
  /** Id of the element Halfnod read for this page node in its latest reading of the page, or null. */
  elementId(node: Element): string | null;
  setSettings(s: Settings): void;
  status(): ContentStatus;
  destroy(): void;
}

interface Target {
  el: El;
  node: Element;
}

type Flow =
  | { kind: 'main' }
  | { kind: 'chips'; target: Target; op: Op; privateValues: Set<string> }
  | { kind: 'keyboard'; target: Target | null; buffer: string; vocab: string[] }
  | { kind: 'goal' }
  /** Waiting for the goal to be said on the phone. */
  | { kind: 'listen' };

const TOGGLE_DEBOUNCE_MS = 400;
const NOTICE_MS = 4000;
const REFRESH_MIN_MS = 800;
const MARKS_EVERY_MS = 200;
const PREV_KEEP = 20;
/** After a failed or refused API call, stay on local predictions this long. */
const AI_RETRY_MS = 60_000;
/** A garbled model answer is not an outage: the same page is asked once more after this long. */
const MODEL_RETRY_MS = 2000;
/** Least time between two calls to the ranking API from one page. */
const REMOTE_MIN_MS = 3000;
const KEY_NAMES: Record<string, string> = { Space: 'Space', Enter: 'Enter' };
const LISTEN_TEXT = 'On your phone, tap “Say what you want” and say your goal.';
const LISTEN_OFFLINE_TEXT = 'Your phone is not connected. Open the Halfnod switch on it, then tap “Say what you want”.';

function menuHash(items: ScanItem[]): string {
  const parts: string[] = [];
  const walk = (list: ScanItem[]): void => {
    for (const it of list) {
      parts.push(`${it.id}|${it.label}|${it.elId ?? ''}`);
      if (it.children) {
        parts.push('(');
        walk(it.children);
        parts.push(')');
      }
    }
  };
  walk(items);
  return hashKey(parts);
}

function hashKey(parts: string[]): string {
  let h = 2166136261;
  for (const p of parts) {
    for (let i = 0; i < p.length; i++) {
      h ^= p.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x1f;
  }
  return `${parts.length}:${(h >>> 0).toString(36)}`;
}

export function createController(deps: ControllerDeps): Controller {
  const { doc } = deps;
  const win = doc.defaultView as Window;
  let settings = deps.settings;
  const tab: TabState = { ...deps.tab, prev: [...deps.tab.prev] };

  let active = false;
  let userPaused = false;
  let busy: string | null = null;
  let notice: { text: string; until: number } | null = null;
  /** The phone switch dropped: said in the panel until it is back or unpaired. */
  let phoneDown = false;
  let phoneLink: PhoneLink = 'off';
  let lastToggle = -Infinity;

  let h: Harvested = { els: [], nodes: new Map(), hasPassword: false, url: '', title: '' };
  let pageKey = '';
  let local: number[] = [];
  let llm: LlmRanking | null = null;
  let llmKey = '';
  let pending: { key: string; ranking: LlmRanking } | null = null;
  let inflight: string | null = null;
  let ai: AiState = 'on';
  let aiRetryAt = 0;
  let lastRemoteAt = -Infinity;
  /** The page key already asked again after a garbled answer (once per page). */
  let modelRetryKey = '';
  /** The page key of a new goal: its ranking is asked for at once, not after REMOTE_MIN_MS. */
  let urgentKey = '';
  let rankedGoal: string | null = tab.goal;
  let remoteTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let lastRefresh = 0;

  let flow: Flow = { kind: 'main' };
  let root: ScanItem[] = [];
  let scanner: Scanner | SteppedScanner = makeScanner();
  let shown: ScanState | null = null;
  /**
   * A freshly loaded menu restarts its scan on the next animation frame, when it can first be painted:
   * a slow frame after a load would otherwise eat most of the first item's highlight time.
   */
  let restartOnFrame: ScanItem[] | null = null;
  /** The last such restart: presses between the load and the restart saw the same first item. */
  let retimed: { from: number; to: number } | null = null;
  let lastAction: { node: Element; before: string | null; op: Op; url: string } | null = null;

  let overlay: Overlay | null = null;
  let raf = 0;
  let marksAt = 0;
  let marksKey = '';
  let observer: MutationObserver | null = null;

  function makeScanner(): Scanner | SteppedScanner {
    const now = () => performance.now();
    return settings.switches === 2
      ? createStepScanner({ now })
      : createScanner({ intervalMs: settings.intervalMs, loopsBeforePause: settings.loopsBeforePause, now });
  }

  const host = (): string => win.location.hostname;
  const say = (text: string): void => {
    notice = { text, until: performance.now() + NOTICE_MS };
  };

  // ---------- page model ----------

  function region(): Region {
    const covered = overlay?.coveredBottom() ?? 0;
    return {
      top: win.scrollY,
      bottom: win.scrollY + Math.max(120, win.innerHeight - covered),
      left: win.scrollX,
      right: win.scrollX + win.innerWidth,
    };
  }

  function keyFor(hv: Harvested): string {
    return hashKey([...hv.els.map(signature), `goal=${tab.goal ?? ''}`, `prev=${tab.prev.length}`]);
  }

  function aiBlocked(): AiState | null {
    // Row-column scanning orders nothing by prediction: asking the model would only spend the budget.
    if (!settings.ai || settings.mode === 'rowcol') return 'off';
    if (h.hasPassword) return 'private';
    if (isExcluded(host(), settings.exclusions)) return 'excluded';
    return null;
  }

  /**
   * Reads the page again. When it holds the same elements as before only the node references are
   * swapped (returns false); otherwise local predictions are redone and the API is asked (returns true).
   * Callers decide whether to rebuild the menu.
   */
  function refresh(force: boolean): boolean {
    lastRefresh = performance.now();
    dirty = false;
    const fresh = harvest(doc, { includeSameOriginFrames: settings.frames });
    const key = keyFor(fresh);
    const same = key === pageKey;
    h = fresh;
    if (same && !force) return false;
    pageKey = key;
    if (tab.goal !== rankedGoal) {
      rankedGoal = tab.goal;
      urgentKey = key;
    }
    local = localPredict(h, tab.goal, tab.prev).probs;
    if (llmKey !== key) llm = null;
    if (pending && pending.key !== key) pending = null;
    requestRemote();
    return true;
  }

  function requestRemote(): void {
    const blocked = aiBlocked();
    if (blocked) {
      ai = blocked;
      return;
    }
    const key = pageKey;
    const urgent = key === urgentKey;
    if (urgent && remoteTimer) {
      clearTimeout(remoteTimer);
      remoteTimer = undefined;
    }
    if ((llm && llmKey === key) || pending?.key === key || inflight || remoteTimer) return;
    const now = performance.now();
    if (now < aiRetryAt) {
      ai = 'paused';
      return;
    }
    if (!urgent && now - lastRemoteAt < REMOTE_MIN_MS) {
      // Pages that keep changing would otherwise ask on every change; ask once, a little later.
      remoteTimer = setTimeout(() => {
        remoteTimer = undefined;
        if (active) requestRemote();
      }, REMOTE_MIN_MS - (now - lastRemoteAt));
      return;
    }
    const body = rankBody(h, local, tab.goal, tab.prev, host());
    if (body.cands.length === 0) return;
    lastRemoteAt = now;
    inflight = key;
    ai = 'thinking';
    let reply: RankReply | null = null;
    const send = async (b: RankBody): Promise<RankReply | null> => (reply = await deps.sendRank(b));
    void remotePredict(body, send).then((ranking) => {
      inflight = null;
      if (!active) return;
      const r = reply as RankReply | null;
      if (!ranking) {
        const reason = r && !r.ok ? r.reason : r ? 'invalid' : 'silent';
        if (reason === 'model' && modelRetryKey !== key && key === pageKey) {
          modelRetryKey = key;
          aiRetryAt = performance.now() + MODEL_RETRY_MS;
          clearTimeout(remoteTimer);
          remoteTimer = setTimeout(() => {
            remoteTimer = undefined;
            if (active) requestRemote();
          }, MODEL_RETRY_MS);
        } else aiRetryAt = performance.now() + AI_RETRY_MS;
        ai = aiBlocked() ?? 'paused';
        // Why the model was not used (budget, rate, offline…) is kept; what was asked never is.
        deps.log.log('ai', { ok: false, reason });
        draw();
        return;
      }
      if (key !== pageKey) {
        requestRemote();
        return;
      }
      ai = 'on';
      pending = { key, ranking };
      deps.log.log('ai', { ok: true, ranked: ranking.order.length, macros: ranking.macros.length, ...(r?.ok ? { ms: r.ms } : {}) });
      draw();
    });
  }

  // ---------- menus ----------

  function probs(): number[] {
    return blend(local, llm, tab.goal);
  }

  function nodeAt(idx: number): Element | null {
    const el = h.els[idx];
    return el ? (h.nodes.get(el.id) ?? null) : null;
  }

  const cardContext: ValueCardOptions = {
    get site() {
      return host();
    },
    options(idx) {
      const node = nodeAt(idx);
      if (node?.localName !== 'select') return null;
      return Array.from((node as HTMLSelectElement).options)
        .map((o) => o.text.trim())
        .filter(Boolean);
    },
    current(idx) {
      const node = nodeAt(idx);
      if (!node) return null;
      if (node.localName === 'select') return (node as HTMLSelectElement).selectedOptions[0]?.text ?? null;
      return readValue(node);
    },
  };

  function mainMenu(): ScanItem[] {
    const r = region();
    if (settings.mode === 'rowcol') return rowColMenu(rowItems(h.els, r));
    const p = probs();
    const tree = pageTreeItems(h.els, p, r);
    if (settings.ui === 'deck') return halfnodMenu(deckItems(h.els, buildDeck(h.els, p, llm)), tree);
    return treeMenu(valueItems(h.els, valueCards(h.els, p, llm, tab.goal, cardContext)), tree);
  }

  function load(items: ScanItem[]): void {
    root = items;
    scanner.load(items);
    restartOnFrame = items;
    retimed = null;
    shown = null;
  }

  function loadMain(): void {
    flow = { kind: 'main' };
    load(mainMenu());
  }

  function toMain(): void {
    loadMain();
    draw();
  }

  /** Index of the element in the current harvest (ids are positions), or -1 if the page moved on. */
  function indexOfEl(el: El): number {
    const i = Number(el.id.slice(1));
    const cur = h.els[i];
    return cur && (cur === el || signature(cur) === signature(el)) ? i : -1;
  }

  function llmValues(el: El): string[] {
    const i = indexOfEl(el);
    return i >= 0 && llm ? (llm.values[i] ?? []) : [];
  }

  function openChips(target: Target, op: Op): void {
    if (target.node.localName === 'select') {
      const options = Array.from((target.node as HTMLSelectElement).options)
        .map((o) => o.text.trim())
        .filter(Boolean);
      flow = { kind: 'chips', target, op: 'SELECT', privateValues: new Set() };
      load(optionItems(options, llmValues(target.el), settings.mode));
      draw();
      return;
    }
    if (settings.mode === 'rowcol') {
      openKeyboard(target);
      return;
    }
    const mine = profileValues(target.el, settings.profile);
    const values = [...mine, ...llmValues(target.el), ...goalValues(tab.goal, host())];
    if (values.length === 0) {
      openKeyboard(target);
      return;
    }
    flow = { kind: 'chips', target, op, privateValues: new Set(mine.map((v) => v.toLowerCase())) };
    load(chipItems(values));
    draw();
  }

  function keyboardMenu(f: Extract<Flow, { kind: 'keyboard' }>): ScanItem[] {
    return keyboardItems(settings.mode === 'halfnod' ? completions(f.buffer, f.vocab) : []);
  }

  function openKeyboard(target: Target | null): void {
    const p = settings.profile;
    const words = [
      tab.goal ?? '',
      ...(target ? llmValues(target.el) : []),
      ...(target ? profileValues(target.el, p) : []),
      h.title,
      ...h.els.map((e) => e.text),
    ];
    const f: Flow = { kind: 'keyboard', target, buffer: '', vocab: vocabulary(words) };
    flow = f;
    load(keyboardMenu(f));
    draw();
  }

  function openGoal(): void {
    flow = { kind: 'goal' };
    load(goalMenuItems({ phone: settings.phoneRoom !== null, hasGoal: Boolean(tab.goal), taskRunning: Boolean(tab.task) }));
    draw();
  }

  function openListen(): void {
    flow = { kind: 'listen' };
    deps.log.log('goal-listen');
    load(listenItems());
    draw();
  }

  // ---------- acting ----------

  /** The live node for an element; finds its re-rendered twin when the page replaced it. */
  function resolve(el: El): Element | null {
    const node = h.nodes.get(el.id);
    if (node?.isConnected && h.els[Number(el.id.slice(1))] === el) return node;
    const fresh = harvest(doc, { includeSameOriginFrames: settings.frames });
    const sig = signature(el);
    const twins = fresh.els.filter((e) => signature(e) === sig);
    if (twins.length === 0) return null;
    const [x, y] = el.bbox;
    twins.sort((a, b) => Math.hypot(a.bbox[0] - x, a.bbox[1] - y) - Math.hypot(b.bbox[0] - x, b.bbox[1] - y));
    return fresh.nodes.get(twins[0].id) ?? null;
  }

  function stale(): void {
    say('That part of the page changed. Scanning it again.');
    busy = null;
    refresh(true);
    loadMain();
    draw();
  }

  async function act(t: Target, op: Op, value: string | undefined, privateValue = false): Promise<Op> {
    const before = op === 'CLICK' ? null : readValue(t.node);
    const url = win.location.href;
    let done = op;
    try {
      await perform({ op, el: t.node, value });
    } catch (e) {
      if (op === 'CLICK' || !t.node.isConnected) throw e;
      await perform({ op: 'CLICK', el: t.node });
      done = 'CLICK';
    }
    lastAction = { node: t.node, before, op: done, url };
    tab.prev = [...tab.prev, actionRepr(t.el, done, done === 'CLICK' ? undefined : value, privateValue)].slice(-PREV_KEEP);
    deps.updateTab({ prev: tab.prev });
    deps.log.log('action', { op: done, label: fieldName(t.el), ...(value !== undefined ? { valueLength: value.length } : {}) });
    return done;
  }

  async function afterAction(): Promise<void> {
    busy = 'Waiting for the page…';
    draw();
    const r = await settle(doc, { ignore: overlay?.host });
    if (r === 'navigated' || !active) return;
    busy = null;
    flow = { kind: 'main' };
    refresh(true);
    loadMain();
    draw();
  }

  async function run(steps: PlanStep[], els: El[]): Promise<void> {
    busy = 'Working…';
    draw();
    try {
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        const el = els[s.idx];
        const node = el ? resolve(el) : null;
        if (!el || !node) {
          stale();
          return;
        }
        if (s.op !== 'CLICK' && s.value === undefined) {
          busy = null;
          openChips({ el, node }, s.op);
          return;
        }
        await act({ el, node }, s.op, s.value);
        if (i < steps.length - 1) await settle(doc, { maxMs: 1500, ignore: overlay?.host });
      }
    } catch {
      stale();
      return;
    }
    await afterAction();
  }

  function actOnElement(elId: string | undefined): void {
    const el = h.els.find((e) => e.id === elId);
    const node = el ? resolve(el) : null;
    if (!el || !node) {
      stale();
      return;
    }
    const op = opFor(el);
    if (op === 'CLICK') void run([{ idx: indexOfEl(el), op }], h.els);
    else openChips({ el, node }, op);
  }

  async function commit(f: Extract<Flow, { kind: 'chips' | 'keyboard' }>, value: string, privateValue: boolean): Promise<void> {
    const target = f.target;
    if (!target) return;
    if (!target.node.isConnected) {
      const node = resolve(target.el);
      if (!node) {
        stale();
        return;
      }
      target.node = node;
    }
    busy = 'Working…';
    draw();
    try {
      await act(target, f.kind === 'chips' ? f.op : opFor(target.el), value, privateValue);
    } catch {
      stale();
      return;
    }
    await afterAction();
  }

  /**
   * Sets or clears the goal and ranks again with it at once: the local ranker with its goal weights now,
   * the model as soon as it answers. The log keeps where the goal came from, never its text.
   */
  function setGoal(goal: string | null, src: GoalSource): void {
    const text = goal?.replace(/\s+/g, ' ').trim() || null;
    tab.goal = text;
    tab.goalSource = text ? src : null;
    deps.updateTab({ goal: tab.goal, goalSource: tab.goalSource });
    deps.log.log('goal', text ? { source: src, words: text.split(' ').length } : { cleared: true });
    if (!active) return;
    if (text && src === 'voice') say('Goal from your phone');
    else if (text && src === 'popup') say('Goal set');
    if (busy) {
      // The page settles first; afterAction ranks again with the new goal.
      flow = { kind: 'main' };
      return;
    }
    flow = { kind: 'main' };
    refresh(true);
    loadMain();
    draw();
  }

  function startTask(): void {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    tab.task = { id, startedAt: Date.now() };
    deps.updateTab({ task: tab.task });
    deps.log.log('task-start', {
      mode: settings.mode,
      ui: settings.ui,
      switches: settings.switches,
      intervalMs: settings.intervalMs,
      goalSource: tab.goal ? tab.goalSource : null,
    });
    say('Task started.');
    toMain();
  }

  function stopTask(completed: boolean): void {
    deps.log.log('task-stop', { completed, goalSource: tab.goal ? tab.goalSource : null });
    tab.task = null;
    deps.updateTab({ task: null });
    say(completed ? 'Task finished.' : 'Task given up.');
    toMain();
  }

  async function undo(): Promise<void> {
    const last = lastAction;
    if (last && last.before !== null && last.node.isConnected) {
      lastAction = null;
      busy = 'Undoing…';
      draw();
      try {
        await perform({ op: last.op === 'SELECT' ? 'SELECT' : 'TYPE', el: last.node, value: last.before });
      } catch {
        // the field went away; the page state is what it is
      }
      tab.prev = tab.prev.slice(0, -1);
      deps.updateTab({ prev: tab.prev });
      deps.log.log('undo', { kind: 'value' });
      say('Undid the last change.');
      await afterAction();
      return;
    }
    if (last && last.url === win.location.href) {
      deps.log.log('undo', { kind: 'none' });
      say('That click cannot be undone here.');
      draw();
      return;
    }
    deps.log.log('undo', { kind: 'history' });
    tab.prev = tab.prev.slice(0, -1);
    deps.updateTab({ prev: tab.prev });
    lastAction = null;
    say('Going back.');
    draw();
    win.history.back();
    await afterAction();
  }

  async function nextPage(): Promise<void> {
    const covered = overlay?.coveredBottom() ?? 0;
    const step = Math.max(200, win.innerHeight - covered - 40);
    const atEnd = win.scrollY + win.innerHeight >= doc.documentElement.scrollHeight - 2;
    if (atEnd) {
      win.scrollTo({ top: 0, behavior: 'instant' });
      say('Back to the top of the page.');
    } else {
      win.scrollBy({ top: step, behavior: 'instant' });
    }
    deps.log.log('page', { top: win.scrollY });
    busy = 'Reading the page…';
    draw();
    await settle(doc, { quietMs: 150, maxMs: 800, ignore: overlay?.host });
    busy = null;
    refresh(true);
    loadMain();
    draw();
  }

  function pauseByUser(): void {
    userPaused = true;
    scanner.pause();
    const focused = doc.activeElement as HTMLElement | null;
    if (focused && isEditableTarget(focused)) focused.blur();
    deps.log.log('pause', { by: 'user' });
    draw();
  }

  function keyboardTarget(): Target | null {
    const focused = doc.activeElement;
    if (focused && isEditableTarget(focused)) {
      for (const [id, node] of h.nodes) {
        if (node === focused) {
          const el = h.els.find((e) => e.id === id);
          if (el) return { el, node };
        }
      }
    }
    const p = probs();
    let best = -1;
    h.els.forEach((el, i) => {
      if (opFor(el) === 'TYPE' && (best < 0 || p[i] > p[best])) best = i;
    });
    if (best < 0) return null;
    const el = h.els[best];
    const node = resolve(el);
    return node ? { el, node } : null;
  }

  function command(id: string): void {
    switch (id) {
      case COMMAND.nextPage:
        void nextPage();
        return;
      case COMMAND.back:
        void undo();
        return;
      case COMMAND.pause:
        pauseByUser();
        return;
      case COMMAND.goal:
        openGoal();
        return;
      case COMMAND.keyboard: {
        const target = keyboardTarget();
        if (!target) {
          say('No text field on this part of the page.');
          draw();
          return;
        }
        openKeyboard(target);
        return;
      }
    }
  }

  function onLeaf(item: ScanItem): void {
    switch (flow.kind) {
      case 'main':
        if (item.kind === 'deck' || item.kind === 'value') void run((item.payload as DeckCard).steps, h.els);
        else if (item.kind === 'element') actOnElement(item.elId);
        else if (item.kind === 'command') command(item.id);
        return;
      case 'chips': {
        const f = flow;
        if (item.id === ITEM.chipsCancel) toMain();
        else if (item.id === ITEM.chipsKeyboard) openKeyboard(f.target);
        else {
          const value = (item.payload as { value: string }).value;
          void commit(f, value, f.privateValues.has(value.toLowerCase()));
        }
        return;
      }
      case 'keyboard': {
        const f = flow;
        if (item.id === ITEM.kbCancel) {
          toMain();
          return;
        }
        if (item.id === ITEM.kbDelete) f.buffer = f.buffer.slice(0, -1);
        else {
          const p = item.payload as { key?: string; complete?: string };
          if (p.complete) f.buffer = `${f.buffer.replace(/\S+$/, '')}${p.complete} `;
          else if (p.key === '\n') {
            const text = f.buffer.trim();
            if (!f.target) {
              if (text) setGoal(text, 'typed');
              else toMain();
            } else if (text) void commit(f, text, false);
            else toMain();
            return;
          } else if (p.key) f.buffer += p.key;
        }
        load(keyboardMenu(f));
        draw();
        return;
      }
      case 'goal':
        if (item.id === ITEM.goalPhone) openListen();
        else if (item.id === ITEM.goalType) openKeyboard(null);
        else if (item.id === ITEM.goalClear) setGoal(null, 'typed');
        else if (item.id === ITEM.taskStart) startTask();
        else if (item.id === ITEM.taskStop) stopTask(true);
        else if (item.id === ITEM.taskGiveUp) stopTask(false);
        else toMain();
        return;
      case 'listen':
        if (item.id === ITEM.goalType) openKeyboard(null);
        else toMain();
        return;
    }
  }

  /**
   * Labels of keys, value chips and cards that type a value would spell out what was typed (or the goal
   * it came from), so the log leaves them out.
   */
  function loggable(item: ScanItem | undefined): string | undefined {
    if (!item || flow.kind === 'keyboard' || flow.kind === 'chips' || item.kind === 'key' || item.kind === 'chip') return undefined;
    if ((item.kind === 'deck' || item.kind === 'value') && (item.payload as DeckCard | undefined)?.steps.some((st) => st.value !== undefined)) {
      return undefined;
    }
    return item.label;
  }

  // ---------- drawing ----------

  function titleOf(st: ScanState): string {
    const parts: string[] = [];
    if (flow.kind === 'chips') parts.push(`${flow.op === 'SELECT' ? 'Choose in' : 'Type into'} ${fieldName(flow.target.el)}`);
    if (flow.kind === 'keyboard') parts.push(flow.target ? `Type into ${fieldName(flow.target.el)}` : 'Type a goal');
    if (flow.kind === 'goal') parts.push('Goal');
    if (flow.kind === 'listen') parts.push('Say it on your phone');
    let level = root;
    for (const id of st.path) {
      const g = level.find((it) => it.id === id);
      if (!g) break;
      if (flow.kind !== 'keyboard') parts.push(g.label);
      level = g.children ?? [];
    }
    return parts.join(' › ');
  }

  function leafIds(item: ScanItem, out: string[] = [], cap = 300): string[] {
    if (out.length >= cap) return out;
    if (item.children) for (const c of item.children) leafIds(c, out, cap);
    else if (item.elId) out.push(item.elId);
    return out;
  }

  function viewportRect(node: Element): DOMRect | null {
    if (!node.isConnected) return null;
    const r = node.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) return null;
    let x = r.left;
    let y = r.top;
    let w: Window | null = node.ownerDocument.defaultView;
    while (w && w !== win) {
      const frame = w.frameElement;
      if (!frame) break;
      const fr = frame.getBoundingClientRect();
      x += fr.left + frame.clientLeft;
      y += fr.top + frame.clientTop;
      w = frame.ownerDocument.defaultView;
    }
    return new DOMRect(x, y, r.width, r.height);
  }

  function unionRect(ids: string[]): DOMRect | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const id of ids) {
      const node = h.nodes.get(id);
      const r = node ? viewportRect(node) : null;
      if (!r) continue;
      x0 = Math.min(x0, r.left);
      y0 = Math.min(y0, r.top);
      x1 = Math.max(x1, r.right);
      y1 = Math.max(y1, r.bottom);
    }
    return x0 === Infinity ? null : new DOMRect(x0, y0, x1 - x0, y1 - y0);
  }

  function marks(st: ScanState): Mark[] {
    const out: Mark[] = [];
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const onScreen = (r: DOMRect) => r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    if (flow.kind === 'chips' || (flow.kind === 'keyboard' && flow.target)) {
      const t = flow.kind === 'chips' ? flow.target : flow.target;
      const r = t ? viewportRect(t.node) : null;
      if (r && onScreen(r)) out.push({ x: r.left, y: r.top, w: r.width, h: r.height, tag: flow.kind === 'chips' && flow.op === 'SELECT' ? 'Choosing here' : 'Typing here', lit: false, target: true });
      return out;
    }
    if (flow.kind !== 'main') return out;
    const rowcolTop = settings.mode === 'rowcol' && st.path.length === 0;
    // Page items are numbered as the panel lists them, after any cards.
    const cards = st.level.filter((it) => it.kind === 'deck' || it.kind === 'value').length;
    st.level.forEach((item, i) => {
      if (item.kind === 'command' || item.id === SOMETHING_ELSE_ID) return;
      const card = item.kind === 'deck' || item.kind === 'value';
      const ids = card ? (item.elId ? [item.elId] : []) : leafIds(item);
      const r = unionRect(ids);
      if (!r || !onScreen(r)) return;
      const n = i - cards + 1;
      const tag =
        item.kind === 'deck'
          ? `Card ${i + 1}`
          : item.kind === 'value'
            ? 'Suggested'
            : item.kind === 'group'
              ? rowcolTop
                ? `Row ${i + 1}`
                : `Group ${n}`
              : String(n);
      out.push({ x: r.left, y: r.top, w: r.width, h: r.height, tag, lit: i === st.index && !st.paused && !busy });
    });
    return mergeMarks(out);
  }

  /**
   * A value card and the tree leaf for the same element outline the same box: one outline carries both
   * tags. The lit outline is drawn last so nothing covers its tag.
   */
  function mergeMarks(marks: Mark[]): Mark[] {
    const byBox = new Map<string, Mark>();
    for (const m of marks) {
      const key = `${Math.round(m.x)},${Math.round(m.y)},${Math.round(m.w)},${Math.round(m.h)}`;
      const seen = byBox.get(key);
      if (seen) {
        seen.tag = `${seen.tag} · ${m.tag}`;
        seen.lit ||= m.lit;
      } else byBox.set(key, { ...m });
    }
    const merged = [...byBox.values()];
    return [...merged.filter((m) => !m.lit), ...merged.filter((m) => m.lit)];
  }

  function view(st: ScanState): PanelView {
    const v: PanelView = {
      flow: flow.kind as FlowKind,
      mode: settings.mode,
      ui: settings.ui,
      switches: settings.switches,
      title: titleOf(st),
      items: st.level,
      lit: st.index,
      paused: st.paused,
      busy,
      notice:
        notice && notice.until > performance.now()
          ? notice.text
          : flow.kind === 'listen'
            ? phoneLink === 'connected'
              ? LISTEN_TEXT
              : LISTEN_OFFLINE_TEXT
            : phoneDown
              ? PHONE_DOWN_TEXT
              : null,
      goal: tab.goal,
      ai,
      taskRunning: Boolean(tab.task),
      pressKeyName: KEY_NAMES[settings.pressKeys[0]] ?? settings.pressKeys[0] ?? 'Space',
    };
    if (flow.kind === 'keyboard') {
      v.buffer = flow.buffer;
      v.keyboardTop = root;
      v.openRow = st.path[0];
    }
    return v;
  }

  function draw(): void {
    if (!active || !overlay) return;
    overlay.mount();
    const st = scanner.tick(performance.now());
    renderPanel(overlay.panel, view(st));
    marksKey = '';
    drawMarks(st, true);
  }

  function drawMarks(st: ScanState, force: boolean): void {
    if (!overlay) return;
    const now = performance.now();
    const key = `${win.scrollX},${win.scrollY},${win.innerWidth},${win.innerHeight},${st.index},${st.paused},${st.path.join('/')},${busy}`;
    if (!force && key === marksKey && now - marksAt < MARKS_EVERY_MS) return;
    marksKey = key;
    marksAt = now;
    renderMarks(overlay.marks, marks(st), win.innerHeight);
  }

  // ---------- loop ----------

  function frame(): void {
    raf = 0;
    if (!active) return;
    if (restartOnFrame) {
      const st0 = scanner.state();
      if (restartOnFrame === root && st0.level === root && st0.path.length === 0) {
        scanner.load(root);
        retimed = { from: st0.startedAt, to: scanner.state().startedAt };
      }
      restartOnFrame = null;
      shown = null;
    }
    const now = performance.now();
    if (notice && notice.until <= now) {
      notice = null;
      shown = null;
    }
    let st = scanner.tick(now);
    const changed = !shown || st.level !== shown.level || st.index !== shown.index || st.paused !== shown.paused;
    if (changed && shown && st.level === shown.level && st.index !== shown.index && !st.paused) {
      deps.log.log('step', { index: st.index, label: loggable(st.level[st.index]), ...(settings.switches === 2 ? { manual: true } : {}) });
    }
    // New predictions and page changes land only when a scan cycle starts over, never mid-cycle.
    const wrapped = changed && shown !== null && st.level === shown.level && st.index === 0 && shown.index > 0;
    const cycleStart = flow.kind === 'main' && st.path.length === 0 && !busy && (st.paused || wrapped);
    if (cycleStart && (pending || (dirty && now - lastRefresh > REFRESH_MIN_MS))) {
      if (pending && pending.key === pageKey) {
        llm = pending.ranking;
        llmKey = pending.key;
      }
      pending = null;
      if (dirty) refresh(false);
      const next = mainMenu();
      if (menuHash(next) !== menuHash(root)) {
        load(next);
        st = scanner.tick(now);
      }
    }
    if (changed || !shown || st.level !== shown.level) {
      shown = st;
      if (overlay) {
        overlay.mount();
        renderPanel(overlay.panel, view(st));
      }
      drawMarks(st, true);
    } else {
      drawMarks(st, false);
    }
    raf = win.requestAnimationFrame(frame);
  }

  const onScroll = (): void => {
    dirty = true;
  };

  function watch(on: boolean): void {
    if (on) {
      observer = new MutationObserver((records) => {
        if (records.some((r) => r.target !== overlay?.host && !(overlay && overlay.host.contains(r.target)))) dirty = true;
      });
      observer.observe(doc.documentElement, { subtree: true, childList: true, characterData: true });
      win.addEventListener('scroll', onScroll, { passive: true });
      win.addEventListener('resize', onScroll, { passive: true });
    } else {
      observer?.disconnect();
      observer = null;
      win.removeEventListener('scroll', onScroll);
      win.removeEventListener('resize', onScroll);
    }
  }

  // ---------- public ----------

  const ctl: Controller = {
    isActive: () => active,

    activate() {
      if (active) return;
      active = true;
      userPaused = false;
      busy = null;
      overlay ??= createOverlay(doc);
      overlay.mount();
      deps.loadFonts();
      scanner = makeScanner();
      flow = { kind: 'main' };
      pageKey = '';
      ai = aiBlocked() ?? 'on';
      watch(true);
      deps.log.log('activate', { mode: settings.mode, ui: settings.ui, switches: settings.switches, intervalMs: settings.intervalMs });
      refresh(true);
      loadMain();
      draw();
      deps.updateTab({ active: true });
      raf = win.requestAnimationFrame(frame);
      void deps.phoneLink?.().then((link) => {
        if (!link || !active) return;
        // Learnt late, not a change: no notice, no pause.
        phoneLink = link;
        const down = link === 'disconnected';
        if (down !== phoneDown) {
          phoneDown = down;
          shown = null;
          draw();
        }
      });
    },

    deactivate() {
      if (!active) return;
      active = false;
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(remoteTimer);
      remoteTimer = undefined;
      watch(false);
      overlay?.unmount();
      deps.log.log('deactivate');
      deps.log.flush();
      deps.updateTab({ active: false });
    },

    toggle() {
      const now = performance.now();
      if (now - lastToggle < TOGGLE_DEBOUNCE_MS) return;
      lastToggle = now;
      if (active) ctl.deactivate();
      else ctl.activate();
    },

    press(t, from) {
      if (!active) return;
      restartOnFrame = null;
      overlay?.flash();
      const src = from ? { src: from.src, lagMs: from.lagMs ?? null } : {};
      if (busy) {
        deps.log.log('press', { t, ignored: 'busy', ...src });
        return;
      }
      if (retimed && t >= retimed.from && t < retimed.to) t = retimed.to;
      const before = scanner.tick(performance.now());
      const at = scanner.historyAt(t);
      const res = scanner.press(t);
      deps.log.log('press', { t, paused: before.paused, lit: at?.itemId ?? null, ...src });
      const wasUserPaused = userPaused;
      userPaused = false;
      if (!res.selected) {
        if (before.paused) deps.log.log('resume', { by: wasUserPaused ? 'user' : 'idle' });
        shown = null;
        draw();
        return;
      }
      const item = res.selected;
      deps.log.log('select', { id: item.id, kind: item.kind, label: loggable(item), flow: flow.kind, descended: res.descended });
      if (res.descended) {
        shown = null;
        draw();
        return;
      }
      onLeaf(item);
      shown = null;
      draw();
    },

    next() {
      if (!active || busy) return;
      const s = scanner as SteppedScanner;
      if (typeof s.next !== 'function') return;
      restartOnFrame = null;
      s.next();
      userPaused = false;
      // The frame loop notices the move (and a wrap to the first item) and logs the step.
      draw();
    },

    back() {
      if (!active || busy) return;
      restartOnFrame = null;
      const r = scanner.back();
      deps.log.log('back', { result: r, flow: flow.kind });
      userPaused = false;
      if (r === 'undo') {
        if (flow.kind !== 'main') toMain();
        else void undo();
      }
      shown = null;
      draw();
    },

    phone(link) {
      const wasDown = phoneDown;
      phoneDown = link === 'disconnected';
      phoneLink = link;
      if (!active) return;
      deps.log.log('phone', { link });
      if (phoneDown && !wasDown) {
        // Nothing gets selected while the person may not be able to press: wait for the next press.
        if (!scanner.state().paused) {
          scanner.pause();
          deps.log.log('pause', { by: 'phone' });
        }
        notice = null;
      }
      if (link === 'connected') say('Phone connected');
      shown = null;
      draw();
    },

    goal(text, src) {
      setGoal(text, src);
    },

    passThrough(target) {
      return userPaused && isEditableTarget(target);
    },

    elementId(node) {
      for (const [id, n] of h.nodes) if (n === node) return id;
      return null;
    },

    setSettings(s) {
      const rescan = s.mode !== settings.mode || s.switches !== settings.switches || s.intervalMs !== settings.intervalMs || s.loopsBeforePause !== settings.loopsBeforePause;
      const menuChanged = s.ui !== settings.ui;
      settings = s;
      if (!active) return;
      if (rescan) {
        scanner = makeScanner();
        flow = { kind: 'main' };
      }
      if (rescan || menuChanged) {
        deps.log.log('mode', { mode: s.mode, ui: s.ui, switches: s.switches, intervalMs: s.intervalMs });
        flow = { kind: 'main' };
      }
      ai = aiBlocked() ?? (ai === 'paused' || ai === 'thinking' ? ai : 'on');
      refresh(true);
      loadMain();
      draw();
    },

    status() {
      return {
        active,
        mode: settings.mode,
        ui: settings.ui,
        goal: tab.goal,
        switches: settings.switches,
        paused: active ? scanner.state().paused : false,
        ai,
        host: host(),
      };
    },

    destroy() {
      ctl.deactivate();
      overlay = null;
    },
  };
  return ctl;
}
