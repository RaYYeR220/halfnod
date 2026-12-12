import type { HeroStep, HeroTask, Regime, RegimeStep } from './task';

/** One scan step is about a second, and the replay runs at real speed. */
export const TICK = 1000;
/** The goal is being said. */
export const INTRO_MS = 1500;
const TALLY_MS = 700;
/** Beats without a press before the replay takes over again. */
const IDLE_BEATS = 14;

/**
 * intro: the goal is said · scan: the highlight moves · value: value cards are offered ·
 * done: landed, row-column still crawling · tally: the rest of the crawl counted up · end: the whole task.
 */
export type Phase = 'intro' | 'scan' | 'value' | 'done' | 'tally' | 'end';

export interface ValueCard {
  kind: 'value' | 'keyboard';
  label: string;
  lit: boolean;
}

export type Now =
  | { kind: 'goal'; regime: Regime }
  | { kind: 'action'; n: number; action: string; card: boolean }
  | { kind: 'wrong' }
  | { kind: 'end'; you: boolean; halfnod: number; rowcol: number };

/** What the counters beside the field show. */
export interface Readout {
  halfnod: number;
  rowcol: number;
  halfnodNote: string;
  rowcolNote: string;
  rail: ('past' | 'current' | 'next')[];
  now: Now;
  you: boolean;
  cards: { typed: boolean; items: ValueCard[] } | null;
}

export type PressResult = 'restarted' | 'wait' | 'miss' | 'group' | 'field' | 'done' | 'typed';

/**
 * The replay of one task as a state machine: no drawing, no timers. `tick()` is one beat and returns the
 * delay to the next one; `press()` is the visitor being the switch.
 */
export class Replay {
  readonly task: HeroTask;
  regime: Regime = 'say';
  previousRegime: Regime = 'say';
  regimeAt = -1e6;
  index = 0;
  previousIndex = -1;
  /** When the current page was dealt out. */
  dealtAt = -1e6;
  phase: Phase = 'intro';
  introAt = 0;
  level = 0;
  lit = 0;
  /** Halfnod steps of this action, and row-column steps of the same action. */
  count = 0;
  crawl = 0;
  typed = false;
  typedAt = 0;
  tallyFrom = 0;
  tallyAt = 0;
  mode: 'auto' | 'you' = 'auto';
  pressedAt = -1e6;

  private halfnodBase = 0;
  private rowcolBase = 0;
  private hold = 0;
  private idle = 0;
  private you = false;
  private wrongBeats = 0;
  private readonly now: () => number;

  constructor(task: HeroTask, now: () => number) {
    this.task = task;
    this.now = now;
    this.restart();
  }

  get step(): HeroStep {
    return this.task.steps[this.index];
  }

  get plan(): RegimeStep {
    return this.step.reg[this.regime];
  }

  private get chips(): readonly string[] {
    return this.plan.chips ?? [];
  }

  /** The value card that holds what the task types. */
  private get rightCard(): number {
    return this.chips.findIndex((c) => c.toLowerCase() === this.step.value.toLowerCase());
  }

  /** Index to press now; -1 when nothing is being scanned. */
  get wanted(): number {
    if (this.phase === 'value') return this.rightCard;
    return this.phase === 'scan' ? this.plan.levels[this.level].at : -1;
  }

  restart(): void {
    const t = this.now();
    this.phase = 'intro';
    this.introAt = t;
    this.dealtAt = t;
    this.index = 0;
    this.previousIndex = -1;
    this.you = false;
    this.halfnodBase = this.regime === 'say' ? this.task.dictation : 0;
    this.rowcolBase = 0;
    this.count = 0;
    this.crawl = 0;
    this.typed = false;
    this.wrongBeats = 0;
  }

  setRegime(regime: Regime): void {
    this.previousRegime = this.regime;
    this.regime = regime;
    this.regimeAt = this.now();
    this.restart();
  }

  /** A still for reduced motion: the value card about to type the word that row-column spells letter by letter. */
  decisive(): void {
    this.restart();
    const i = this.task.steps.findIndex((s) => s.op === 'TYPE');
    const before = this.task.steps.slice(0, i);
    const halfnodBefore = before.reduce((a, s) => a + s.reg[this.regime].steps, 0);
    this.halfnodBase += halfnodBefore;
    this.rowcolBase = before.reduce((a, s) => a + s.rowcol, 0);
    this.index = i;
    this.previousIndex = i;
    this.dealtAt = -1e6;
    this.phase = 'value';
    this.level = this.plan.levels.length - 1;
    this.lit = 0;
    this.count = this.plan.reach + 1;
    this.crawl = this.step.rc.reach + 3;
  }

  private start(index: number): void {
    this.previousIndex = this.index;
    this.index = index;
    this.dealtAt = this.now();
    this.phase = 'scan';
    this.level = 0;
    this.lit = 0;
    this.count = 1;
    this.crawl = 1;
    this.hold = 0;
    this.typed = false;
    this.wrongBeats = 0;
  }

  private finish(): number {
    this.halfnodBase += this.count;
    this.rowcolBase += this.step.rowcol;
    if (this.index < this.task.steps.length - 1) this.start(this.index + 1);
    else {
      this.phase = 'end';
      this.hold = 7;
    }
    return TICK;
  }

  /** A press on whatever is lit; false when that is not on the way to the target. */
  private select(): boolean {
    this.pressedAt = this.now();
    if (this.lit !== this.wanted) {
      this.wrongBeats = 2;
      return false;
    }
    this.wrongBeats = 0;
    if (this.phase === 'value') {
      this.phase = 'done';
      this.typed = true;
      this.typedAt = this.now();
      this.hold = 0;
    } else if (this.level < this.plan.levels.length - 1) {
      this.level++;
      this.lit = 0;
      this.count++;
    } else if (this.step.op === 'TYPE') {
      this.phase = 'value';
      this.lit = 0;
      this.count++;
    } else {
      this.phase = 'done';
      this.hold = 0;
    }
    return true;
  }

  /** One beat of the replay; returns how long until the next. */
  tick(): number {
    if (this.mode === 'you' && ++this.idle > IDLE_BEATS) {
      this.mode = 'auto';
      this.idle = 0;
    }
    if (this.wrongBeats > 0) this.wrongBeats--;
    const step = this.step;
    switch (this.phase) {
      case 'intro':
        this.start(0);
        return TICK;
      case 'end':
        if (--this.hold > 0) return TICK;
        this.restart();
        return INTRO_MS;
      case 'tally':
        return this.finish();
      case 'done': {
        if (this.crawl < step.rowcol) this.crawl++;
        this.hold++;
        const left = step.rowcol - this.crawl;
        if (left <= 0 && this.hold >= 2) return this.finish();
        // A short crawl arrives at real speed; a long one is counted up.
        if (left > 0 && left <= 2 && step.op === 'CLICK') return TICK;
        if (this.hold < 2) return TICK;
        this.phase = 'tally';
        this.tallyFrom = this.crawl;
        this.tallyAt = this.now();
        return TALLY_MS + TICK;
      }
      default: {
        if (this.crawl < step.rowcol) this.crawl++;
        if (this.mode === 'auto' && this.lit === this.wanted) {
          this.select();
          return TICK;
        }
        const n = this.phase === 'value' ? this.chips.length + 1 : this.plan.levels[this.level].kids.length;
        this.lit = (this.lit + 1) % n;
        this.count++;
        return TICK;
      }
    }
  }

  /** One manual beat of the replay, whoever was pressing. */
  stepOnce(): void {
    const mode = this.mode;
    this.mode = 'auto';
    this.tick();
    this.mode = mode;
  }

  /** The visitor is the switch. */
  press(): PressResult {
    this.idle = 0;
    this.mode = 'you';
    if (this.phase === 'end') {
      this.restart();
      return 'restarted';
    }
    this.you = true;
    if (this.phase !== 'scan' && this.phase !== 'value') return 'wait';
    if (!this.select()) return 'miss';
    // select() has moved the phase on.
    const after = this.phase as Phase;
    if (after === 'done') return this.typed ? 'typed' : 'done';
    return after === 'value' ? 'field' : 'group';
  }

  private rowcolShown(): number {
    const { rowcol } = this.step;
    if (this.phase !== 'tally') return Math.min(this.crawl, rowcol);
    return Math.round(this.tallyFrom + (rowcol - this.tallyFrom) * Math.min(1, (this.now() - this.tallyAt) / TALLY_MS));
  }

  private cards(): Readout['cards'] {
    const { step } = this;
    if (step.op !== 'TYPE' || (this.phase !== 'value' && !this.typed) || this.phase === 'end') return null;
    const right = this.rightCard;
    const items: ValueCard[] = this.chips.map((c, i) => ({ kind: 'value', label: `Type "${c}" into ${step.field}`, lit: this.phase === 'value' && i === this.lit }));
    if (this.typed) return { typed: true, items: [items[right]] };
    return { typed: false, items: [...items, { kind: 'keyboard', label: 'Keyboard…', lit: this.lit === items.length }] };
  }

  readout(): Readout {
    const { step, phase } = this;
    const resting = phase === 'intro' || phase === 'end';
    const halfnod = this.halfnodBase + (resting ? 0 : this.count);
    const rowcol = this.rowcolBase + (resting ? 0 : this.rowcolShown());
    const landed = phase === 'done' || phase === 'tally';
    let halfnodNote = landed ? `landed in ${this.count}` : `this action ${this.count}`;
    let rowcolNote =
      phase === 'tally' ? `+${step.rowcol - this.tallyFrom} still to crawl` : this.crawl >= step.rowcol ? `landed in ${step.rowcol}` : `this action ${this.crawl}`;
    let now: Now = { kind: 'action', n: this.index + 1, action: step.action, card: phase === 'value' };
    if (phase === 'intro') {
      halfnodNote = this.regime === 'say' ? `goal said: ${this.task.dictation} steps` : 'goal known: 0';
      rowcolNote = '';
      now = { kind: 'goal', regime: this.regime };
    } else if (phase === 'end') {
      halfnodNote = rowcolNote = 'whole task';
      now = { kind: 'end', you: this.you, halfnod, rowcol };
    } else if (this.wrongBeats > 0) now = { kind: 'wrong' };
    return {
      halfnod,
      rowcol,
      halfnodNote,
      rowcolNote,
      rail: this.task.steps.map((_, i) => (phase === 'end' || (phase !== 'intro' && i < this.index) ? 'past' : phase !== 'intro' && i === this.index ? 'current' : 'next')),
      now,
      you: this.mode === 'you',
      cards: this.cards(),
    };
  }
}

/** The replay's last readout, for a page without JavaScript. */
export function finalReadout(task: HeroTask): Readout {
  const { say, rowcol } = task.totals;
  return {
    halfnod: say,
    rowcol,
    halfnodNote: 'whole task',
    rowcolNote: 'whole task',
    rail: task.steps.map(() => 'past'),
    now: { kind: 'end', you: false, halfnod: say, rowcol },
    you: false,
    cards: null,
  };
}
