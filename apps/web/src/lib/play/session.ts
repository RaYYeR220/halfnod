import { createScanner, type BBox, type El, type Mode, type ScanItem, type Scanner, type ScanState } from '@halfnod/engine';
import {
  CMD,
  ITEM,
  chipItems,
  chipsFor,
  completionsFor,
  fieldName,
  goalVocab,
  halfnodMenu,
  halfnodTree,
  isVisibleOption,
  keyboardItems,
  normValue,
  optionItems,
  rowColMenu,
  rowColPages,
  selectOptions,
  typeable,
  valueCards,
  valueItems,
  type DeckCard,
} from './menus';
import { prepareStep, type PackTask, type StepModel } from './pack';

/** Full loops over a level without a press before the scan pauses (the extension's default). */
export const LOOPS_BEFORE_PAUSE = 3;
export const LANDED_MS = 900;
export const SKIP_MS = 3200;
/** A highlight position shown for less than this when its scan ends was not seen and is not counted. */
export const SEEN_MS = 100;
/** Viewport page height the benchmark's row-column scan pages by. */
export const PAGE_H = 1080;

export type FlowKind = 'main' | 'chips' | 'keyboard' | 'options' | 'landed' | 'skipped' | 'done';

type Flow =
  | { kind: 'main' }
  | { kind: 'chips'; t: number }
  | { kind: 'keyboard'; t: number }
  | { kind: 'options'; t: number }
  | { kind: 'landed'; until: number; advance: number }
  | { kind: 'skipped'; until: number }
  | { kind: 'done' };

export interface PlayEvent {
  id: number;
  kind: 'wrong' | 'landed' | 'skipped' | 'page' | 'paused' | 'resumed' | 'done' | 'typed';
  text: string;
}

export interface Mark {
  box: BBox;
  tag: string;
  lit: boolean;
  /** The field being typed into, or the element just landed on. */
  target?: boolean;
  done?: boolean;
}

export interface Counts {
  steps: number;
  presses: number;
  /** Scanning time (pauses left out), ms. */
  activeMs: number;
  /** Steps counted per task step (the goal's steps are in goalSteps). */
  perStep: number[];
  goalSteps: number;
}

export interface PlayView {
  mode: Mode;
  flow: FlowKind;
  stepIndex: number;
  nSteps: number;
  op: StepModel['op'];
  value: string;
  /** Breadcrumb for the level being scanned; empty at the top. */
  title: string;
  items: ScanItem[];
  /** Highlighted index in items, -1 for none. */
  lit: number;
  paused: boolean;
  /** When the current scan of this level began (highlight boundaries fall on startedAt + k·interval). */
  startedAt: number;
  path: string[];
  buffer: string;
  /** Keyboard flow: the keyboard's top level and the row open inside it, if any. */
  keyboardTop: ScanItem[] | null;
  openRow: string | null;
  page: number;
  pageCount: number;
  marks: Mark[];
  /** What the camera should keep in view, in page pixels. */
  focus: BBox | null;
  note: string | null;
  counts: Counts;
}

export interface SessionOptions {
  task: PackTask;
  mode: Mode;
  intervalMs: number;
  now: () => number;
  landedMs?: number;
  skipMs?: number;
}

export type PressResult =
  | { kind: 'ignored' }
  | { kind: 'resumed' }
  | { kind: 'missed' }
  | { kind: 'descended'; item: ScanItem }
  | { kind: 'selected'; item: ScanItem; outcome: 'correct' | 'wrong' | 'command' | 'entry' };

interface Run {
  start: number;
  n: number;
  open: boolean;
}

function union(boxes: BBox[]): BBox | null {
  if (boxes.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y, w, h] of boxes) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w);
    y1 = Math.max(y1, y + h);
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

export function leavesOf(item: ScanItem, out: ScanItem[] = []): ScanItem[] {
  if (item.children && item.children.length > 0) for (const c of item.children) leavesOf(c, out);
  else out.push(item);
  return out;
}

/**
 * One run through a playground task in one mode: the scanner, the menus of each step, the counts.
 * Time comes from `now` (epoch ms on the page's clock); presses carry their own time and may be late.
 *
 * Steps are counted as the benchmark counts them: every highlight position shown up to the press that
 * selects (position k of a scan costs k + 1), plus every position shown in a scan left without a choice.
 */
export class PlaySession {
  readonly task: PackTask;
  readonly mode: Mode;
  private readonly now: () => number;
  private readonly landedMs: number;
  private readonly skipMs: number;
  private interval: number;
  private scanner: Scanner;
  private run: Run = { start: 0, n: 0, open: false };
  private flow: Flow = { kind: 'main' };
  private stepIdx = 0;
  private model!: StepModel;
  private mainMenu: ScanItem[] = [];
  private rcPages: El[][][] = [];
  private pageNo = 0;
  private buffer = '';
  private vocab: string[];
  private pausedSince: number | null = null;
  private byUser = false;
  private seq = 0;
  readonly counts: Counts;
  readonly events: PlayEvent[] = [];
  readonly startedAt: number;
  finishedAt: number | null = null;

  constructor(opts: SessionOptions) {
    this.task = opts.task;
    this.mode = opts.mode;
    this.now = opts.now;
    this.interval = opts.intervalMs;
    this.landedMs = opts.landedMs ?? LANDED_MS;
    this.skipMs = opts.skipMs ?? SKIP_MS;
    this.vocab = goalVocab(this.task.sayGoal.text);
    this.scanner = this.makeScanner();
    const goalSteps = this.mode === 'halfnod' ? this.task.sayGoal.voiceSteps : 0;
    this.counts = { steps: goalSteps, presses: 0, activeMs: 0, perStep: new Array(this.task.steps.length).fill(0), goalSteps };
    this.startedAt = this.now();
    this.lastActive = this.startedAt;
    this.enterStep(0);
  }

  private lastActive: number;

  get intervalMs(): number {
    return this.interval;
  }

  get stepModel(): StepModel {
    return this.model;
  }

  get flowKind(): FlowKind {
    return this.flow.kind;
  }

  get typed(): string {
    return this.buffer;
  }

  get page(): number {
    return this.pageNo;
  }

  /** The target page and rows, for row-column mode. */
  get rowColPageList(): El[][][] {
    return this.rcPages;
  }

  /** Halfnod's top-level menu for this step (value cards, the page tree, the commands). */
  get mainMenuItems(): ScanItem[] {
    return this.mainMenu;
  }

  get goal(): string {
    return this.task.sayGoal.text;
  }

  /** Words the completion row offers (the short goal's words). */
  get vocabulary(): string[] {
    return this.vocab;
  }

  scanState(): ScanState {
    return this.scanner.state();
  }

  private makeScanner(): Scanner {
    return createScanner({ intervalMs: this.interval, loopsBeforePause: LOOPS_BEFORE_PAUSE, now: this.now });
  }

  private emit(kind: PlayEvent['kind'], text: string): void {
    this.events.push({ id: ++this.seq, kind, text });
    if (this.events.length > 50) this.events.splice(0, this.events.length - 50);
  }

  // ---------- counting ----------

  private add(n: number): void {
    if (n <= 0) return;
    this.counts.steps += n;
    if (this.stepIdx < this.counts.perStep.length) this.counts.perStep[this.stepIdx] += n;
  }

  private startRun(): void {
    const st = this.scanner.state();
    this.run = { start: st.startedAt, n: st.level.length, open: !st.paused && st.level.length > 0 };
  }

  private cap(k: number): number {
    return Math.max(0, Math.min(k, LOOPS_BEFORE_PAUSE * this.run.n));
  }

  /** Closes the current scan at a press at tp: positions 0..k were shown. */
  private closeByPress(tp: number): void {
    if (!this.run.open) return;
    this.run.open = false;
    this.add(this.cap(Math.floor((tp - this.run.start) / this.interval) + 1));
  }

  /**
   * Closes the current scan at time t without a choice: every position shown for at least SEEN_MS before t
   * counts. (A menu replaced within the same moment, such as the top level that comes back for an instant
   * after a choice, was never seen.)
   */
  private closeAt(t: number): void {
    if (!this.run.open) return;
    this.run.open = false;
    this.add(this.cap(Math.ceil((t - this.run.start - SEEN_MS) / this.interval)));
  }

  private trackActive(t: number, scanning: boolean): void {
    if (scanning) this.counts.activeMs += Math.max(0, t - this.lastActive);
    this.lastActive = t;
  }

  private load(items: ScanItem[]): void {
    this.closeAt(this.now());
    this.scanner.load(items);
    this.startRun();
  }

  // ---------- steps ----------

  private enterStep(i: number): void {
    if (i >= this.task.steps.length) {
      this.flow = { kind: 'done' };
      this.finishedAt = this.now();
      this.emit('done', 'Task done.');
      return;
    }
    this.stepIdx = i;
    this.model = prepareStep(this.task, i);
    this.buffer = '';
    this.pageNo = 0;
    if (this.model.unreachable !== null) {
      // Charged the benchmark's cost for this step, identical for every method.
      this.add(this.model.bench.rowcol);
      this.flow = { kind: 'skipped', until: this.now() + this.skipMs };
      this.emit('skipped', `Step ${i + 1} skipped: its target is not one item a scanner can reach. Counted ${this.model.bench.rowcol} steps, the same for both modes.`);
      return;
    }
    if (this.mode === 'halfnod') {
      const cards = valueCards(this.model.cands, this.model.probs, this.model, this.goal, this.task.website);
      this.mainMenu = halfnodMenu(valueItems(this.model.cands, cards), halfnodTree(this.model));
    } else {
      this.rcPages = rowColPages(this.model.cands);
    }
    this.toMain();
  }

  private toMain(): void {
    this.flow = { kind: 'main' };
    this.load(this.mode === 'halfnod' ? this.mainMenu : this.rowColMenuNow());
  }

  private rowColMenuNow(): ScanItem[] {
    return rowColMenu(this.rcPages[this.pageNo] ?? [], this.pageNo, this.rcPages.length);
  }

  private complete(advance: number, el: El | undefined): void {
    this.closeAt(this.now());
    this.flow = { kind: 'landed', until: this.now() + this.landedMs, advance };
    const what = el ? fieldName(el) : 'the target';
    this.emit('landed', advance > 1 ? `Done: ${advance} steps in one card.` : `Landed on ${what}.`);
  }

  private wrong(text = 'Not this one.'): void {
    this.emit('wrong', text);
  }

  // ---------- time ----------

  /** Brings the session to now: ends the landed and skipped moments, notices an auto-pause. */
  tick(): void {
    const t = this.now();
    const f = this.flow;
    if (f.kind === 'landed' || f.kind === 'skipped') {
      this.trackActive(t, false);
      if (t >= f.until) this.enterStep(this.stepIdx + (f.kind === 'landed' ? f.advance : 1));
      return;
    }
    if (f.kind === 'done') return;
    const st = this.scanner.tick(t);
    if (st.paused) {
      if (this.run.open) {
        this.closeAt(t);
        this.emit('paused', 'Scanning paused. Press to go on.');
      }
      if (this.pausedSince === null) this.pausedSince = t;
      this.trackActive(t, false);
    } else this.trackActive(t, true);
  }

  get interactive(): boolean {
    const k = this.flow.kind;
    return k === 'main' || k === 'chips' || k === 'keyboard' || k === 'options';
  }

  // ---------- input ----------

  press(tPress: number): PressResult {
    this.tick();
    if (!this.interactive) return { kind: 'ignored' };
    this.counts.presses += 1;
    const t = this.now();
    if (this.scanner.state().paused) {
      this.scanner.press(t);
      this.pausedSince = null;
      this.byUser = false;
      this.startRun();
      this.emit('resumed', 'Scanning.');
      return { kind: 'resumed' };
    }
    const tp = Number.isFinite(tPress) ? Math.min(tPress, t) : t;
    const r = this.scanner.press(tp);
    if (!r.selected) return { kind: 'missed' };
    this.closeByPress(tp);
    if (r.descended) {
      this.startRun();
      return { kind: 'descended', item: r.selected };
    }
    this.startRun();
    return { kind: 'selected', item: r.selected, outcome: this.select(r.selected) };
  }

  /** Up one level; at the top of a typing or choosing list, back to the page. */
  back(): void {
    this.tick();
    if (!this.interactive) return;
    this.closeAt(this.now());
    const r = this.scanner.back();
    this.pausedSince = null;
    this.byUser = false;
    this.startRun();
    if (r === 'undo' && this.flow.kind !== 'main') this.toMain();
  }

  /** Pauses, or resumes (without counting a press). */
  togglePause(): void {
    this.tick();
    if (!this.interactive) return;
    const t = this.now();
    if (this.scanner.state().paused) {
      this.scanner.press(t);
      this.pausedSince = null;
      this.byUser = false;
      this.startRun();
      this.emit('resumed', 'Scanning.');
      return;
    }
    this.closeAt(t);
    this.scanner.pause();
    this.pausedSince = t;
    this.byUser = true;
    this.emit('paused', 'Paused. Press to go on.');
  }

  /** Paused by the person (Pause button or the Pause command), not by the scan running out of loops. */
  get pausedByUser(): boolean {
    return this.paused && this.byUser;
  }

  get paused(): boolean {
    return this.interactive && this.scanner.state().paused;
  }

  /** New scan speed; the level being scanned starts over at the top of the current menu. */
  setIntervalMs(ms: number): void {
    if (!(ms > 0) || ms === this.interval) return;
    this.tick();
    const t = this.now();
    this.closeAt(t);
    const st = this.scanner.state();
    const wasPaused = st.paused;
    this.interval = ms;
    this.scanner = this.makeScanner();
    if (wasPaused) this.scanner.pause();
    if (this.interactive) {
      if (this.flow.kind === 'main') this.toMain();
      else if (this.flow.kind === 'keyboard') this.load(this.keyboardMenu());
      else if (this.flow.kind === 'chips') this.load(this.chipsMenu(this.flow.t));
      else if (this.flow.kind === 'options') this.load(this.optionsMenu(this.flow.t));
    }
  }

  // ---------- selections ----------

  private isTarget(idx: number): boolean {
    return this.model.targets.includes(idx);
  }

  private candIndex(elId: string | undefined): number {
    return elId === undefined ? -1 : this.model.cands.findIndex((el) => el.id === elId);
  }

  private select(item: ScanItem): 'correct' | 'wrong' | 'command' | 'entry' {
    switch (this.flow.kind) {
      case 'main':
        return this.selectMain(item);
      case 'chips':
        return this.selectChip(item, this.flow.t);
      case 'options':
        return this.selectOption(item, this.flow.t);
      case 'keyboard':
        return this.selectKey(item, this.flow.t);
      default:
        return 'command';
    }
  }

  private selectMain(item: ScanItem): 'correct' | 'wrong' | 'command' | 'entry' {
    if (item.id === CMD.pause) {
      this.closeAt(this.now());
      this.scanner.pause();
      this.byUser = true;
      this.pausedSince = this.now();
      this.emit('paused', 'Paused. Press to go on.');
      return 'command';
    }
    if (item.id === CMD.nextPage) {
      this.pageNo = (this.pageNo + 1) % Math.max(1, this.rcPages.length);
      this.load(this.rowColMenuNow());
      this.emit('page', this.pageNo === 0 ? 'Back at the top of the page.' : `Page ${this.pageNo + 1} of ${this.rcPages.length}.`);
      return 'command';
    }
    if (item.kind === 'value') {
      const card = item.payload as DeckCard;
      const n = this.cardCovers(card);
      if (n > 0) {
        this.complete(n, this.model.cands[card.steps[0].idx]);
        return 'correct';
      }
      this.wrong(card.steps.length > 1 ? 'Not this one: the card does something else.' : 'Not this one.');
      return 'wrong';
    }
    const idx = this.candIndex(item.elId);
    if (idx < 0 || !this.isTarget(idx)) {
      this.wrong();
      return 'wrong';
    }
    if (this.model.op === 'CLICK') {
      this.complete(1, this.model.cands[idx]);
      return 'correct';
    }
    if (this.mode === 'halfnod') {
      this.flow = { kind: 'chips', t: idx };
      this.load(this.chipsMenu(idx));
    } else if (this.model.op === 'TYPE') {
      this.flow = { kind: 'keyboard', t: idx };
      this.load(this.keyboardMenu());
    } else {
      this.flow = { kind: 'options', t: idx };
      this.load(this.optionsMenu(idx));
    }
    return 'entry';
  }

  /**
   * How many gold steps (from this one) a card does exactly: 0 when any action differs. A single card must
   * act on the target with the gold value; a macro's later actions must act on the same element as the
   * later steps' targets (Mind2Web ids change between snapshots, so: same tag, text and box within 10 px).
   */
  /** Whether choosing this card would do the step (and any later steps it covers) exactly. */
  cardMatches(card: DeckCard): boolean {
    return this.interactive && this.cardCovers(card) > 0;
  }

  private cardCovers(card: DeckCard): number {
    const steps = this.task.steps;
    if (this.stepIdx + card.steps.length > steps.length) return 0;
    for (let j = 0; j < card.steps.length; j++) {
      const a = card.steps[j];
      const gold = steps[this.stepIdx + j];
      if (a.op !== gold.op) return 0;
      if (a.op !== 'CLICK' && normValue(a.value) !== normValue(gold.value)) return 0;
      if (j === 0) {
        if (!this.isTarget(a.idx)) return 0;
        continue;
      }
      const el = this.model.cands[a.idx];
      const later = prepareStep(this.task, this.stepIdx + j);
      if (later.unreachable !== null || !later.targets.some((t) => sameElement(later.cands[t], el))) return 0;
    }
    return card.steps.length;
  }

  private chipsMenu(t: number): ScanItem[] {
    const el = this.model.cands[t];
    let chips = chipsFor(this.model.values[t], this.goal);
    if (this.model.op === 'SELECT') chips = chips.filter((c) => isVisibleOption(el.text, c));
    return chipItems(chips, this.model.op);
  }

  private optionsMenu(t: number): ScanItem[] {
    return optionItems(selectOptions(this.model.cands[t].text, this.model.value));
  }

  private keyboardMenu(): ScanItem[] {
    return keyboardItems(this.mode === 'halfnod' ? completionsFor(this.buffer, this.vocab) : []);
  }

  private selectChip(item: ScanItem, t: number): 'correct' | 'wrong' | 'command' | 'entry' {
    if (item.id === ITEM.chipsCancel) {
      this.toMain();
      return 'command';
    }
    if (item.id === ITEM.chipsKeyboard) {
      this.flow = { kind: 'keyboard', t };
      this.load(this.keyboardMenu());
      return 'entry';
    }
    if (item.id === ITEM.chipsOptions) {
      this.flow = { kind: 'options', t };
      this.load(this.optionsMenu(t));
      return 'entry';
    }
    return this.selectOption(item, t);
  }

  private selectOption(item: ScanItem, t: number): 'correct' | 'wrong' | 'command' | 'entry' {
    if (item.id === ITEM.chipsCancel) {
      this.toMain();
      return 'command';
    }
    const value = (item.payload as { value?: string } | undefined)?.value ?? item.label;
    if (normValue(value) === normValue(this.model.value)) {
      this.complete(1, this.model.cands[t]);
      return 'correct';
    }
    this.wrong(`Not this one: the task needs “${this.model.value}”.`);
    return 'wrong';
  }

  private selectKey(item: ScanItem, t: number): 'correct' | 'wrong' | 'command' | 'entry' {
    if (item.id === ITEM.kbCancel) {
      this.buffer = '';
      this.toMain();
      return 'command';
    }
    if (item.id === ITEM.kbDelete) {
      this.buffer = this.buffer.slice(0, -1);
      this.load(this.keyboardMenu());
      return 'entry';
    }
    const p = item.payload as { key?: string; complete?: string } | undefined;
    if (p?.complete !== undefined) {
      const start = this.buffer.lastIndexOf(' ') + 1;
      this.buffer = `${this.buffer.slice(0, start)}${p.complete} `;
    } else if (p?.key === '\n') {
      if (typeable(this.buffer) === typeable(this.model.value)) {
        this.complete(1, this.model.cands[t]);
        return 'correct';
      }
      this.wrong(`Not yet: the task needs “${this.model.value}”.`);
      this.load(this.keyboardMenu());
      return 'wrong';
    } else if (p?.key !== undefined) {
      this.buffer += p.key;
    }
    this.emit('typed', this.buffer.trim() ? `Typed: ${this.buffer}` : 'Space');
    this.load(this.keyboardMenu());
    return 'entry';
  }

  // ---------- view ----------

  private titleOf(st: ScanState): string {
    const f = this.flow;
    if (f.kind === 'chips') return `Type into ${fieldName(this.model.cands[f.t])}`;
    if (f.kind === 'options') return `Choose in ${fieldName(this.model.cands[f.t])}`;
    if (f.kind === 'keyboard') return `Typing into ${fieldName(this.model.cands[f.t])}`;
    if (f.kind !== 'main' || st.path.length === 0) return '';
    let level = this.mainMenu.length > 0 && this.mode === 'halfnod' ? this.mainMenu : this.rowColMenuNow();
    let label = '';
    for (const id of st.path) {
      const g = level.find((it) => it.id === id);
      if (!g) break;
      label = g.label;
      level = g.children ?? [];
    }
    return label;
  }

  private boxOf(elId: string | undefined): BBox | null {
    if (elId === undefined) return null;
    return this.model.cands.find((el) => el.id === elId)?.bbox ?? null;
  }

  private itemBox(item: ScanItem): BBox | null {
    if (item.kind === 'value') {
      const card = item.payload as DeckCard;
      return this.model.cands[card.steps[0].idx]?.bbox ?? null;
    }
    return union(leavesOf(item).map((l) => this.boxOf(l.elId)).filter((b): b is BBox => b !== null));
  }

  private marks(st: ScanState): { marks: Mark[]; focus: BBox | null } {
    const f = this.flow;
    if (f.kind === 'chips' || f.kind === 'keyboard' || f.kind === 'options') {
      const box = this.model.cands[f.t].bbox;
      return { marks: [{ box, tag: f.kind === 'options' ? 'Choosing here' : 'Typing here', lit: false, target: true }], focus: box };
    }
    if (f.kind === 'landed') {
      const t = this.model.targets[0];
      const box = t === undefined ? null : this.model.cands[t].bbox;
      return { marks: box ? [{ box, tag: 'Landed', lit: false, done: true }] : [], focus: box };
    }
    if (f.kind !== 'main') return { marks: [], focus: f.kind === 'skipped' ? this.model.targetBox : null };
    const rowcolTop = this.mode === 'rowcol' && st.path.length === 0;
    const cards = st.level.filter((it) => it.kind === 'value').length;
    const out: Mark[] = [];
    let focus: BBox | null = null;
    st.level.forEach((item, i) => {
      if (item.kind === 'command') return;
      const box = this.itemBox(item);
      if (!box) return;
      const n = i - cards + 1;
      const tag = item.kind === 'value' ? 'Suggested' : item.kind === 'group' ? (rowcolTop ? `Row ${i + 1}` : `Group ${n}`) : String(n);
      const lit = i === st.index && !st.paused;
      if (lit) focus = box;
      out.push({ box, tag, lit });
    });
    if (this.mode === 'rowcol' && (focus === null || st.path.length === 0)) {
      // Row-column scanning moves through a viewport page: keep that page in view.
      const lit = st.level[st.index];
      if (!lit || lit.kind === 'command' || rowcolTop) focus = [0, this.pageNo * PAGE_H, 1280, PAGE_H];
    }
    // Value card and tree leaf for the same element share one outline.
    const byBox = new Map<string, Mark>();
    for (const m of out) {
      const key = m.box.map(Math.round).join(',');
      const seen = byBox.get(key);
      if (seen) {
        seen.tag = `${seen.tag} · ${m.tag}`;
        seen.lit ||= m.lit;
      } else byBox.set(key, { ...m });
    }
    const merged = [...byBox.values()];
    return { marks: [...merged.filter((m) => !m.lit), ...merged.filter((m) => m.lit)], focus };
  }

  view(): PlayView {
    this.tick();
    const st = this.scanner.state();
    const interactive = this.interactive;
    const { marks, focus } = this.marks(st);
    const f = this.flow;
    let keyboardTop: ScanItem[] | null = null;
    let openRow: string | null = null;
    if (f.kind === 'keyboard') {
      keyboardTop = this.keyboardMenu();
      openRow = st.path.find((id) => id.startsWith('kb:row:')) ?? null;
    }
    let note: string | null = null;
    if (f.kind === 'skipped') {
      for (let i = this.events.length - 1; i >= 0; i--) {
        if (this.events[i].kind === 'skipped') {
          note = this.events[i].text;
          break;
        }
      }
    }
    return {
      mode: this.mode,
      flow: f.kind,
      stepIndex: this.stepIdx,
      nSteps: this.task.steps.length,
      op: this.model.op,
      value: this.model.value,
      title: interactive ? this.titleOf(st) : '',
      items: interactive ? st.level : [],
      lit: interactive && !st.paused ? st.index : -1,
      paused: interactive && st.paused,
      startedAt: st.startedAt,
      path: st.path,
      buffer: this.buffer,
      keyboardTop,
      openRow,
      page: this.pageNo,
      pageCount: this.rcPages.length,
      marks,
      focus,
      note,
      counts: this.counts,
    };
  }

  /** Steps shown so far, including the scan running now (for a live counter). */
  liveSteps(): number {
    this.tick();
    if (!this.run.open || !this.interactive) return this.counts.steps;
    return this.counts.steps + this.cap(Math.floor((this.now() - this.run.start) / this.interval) + 1);
  }

  get done(): boolean {
    return this.flow.kind === 'done';
  }
}

const SAME_BOX_PX = 10;

/** Same tag, text and attributes, and the same box within 10 px on every side (bench sameElement). */
export function sameElement(a: El, b: El): boolean {
  const attrs = (e: El) => [e.tag, e.text, e.role ?? '', e.label ?? '', e.placeholder ?? '', e.name ?? '', e.inputType ?? '', e.href ?? ''];
  const x = attrs(a);
  const y = attrs(b);
  return x.every((v, i) => v === y[i]) && a.bbox.every((v, i) => Math.abs(v - b.bbox[i]) <= SAME_BOX_PX);
}
