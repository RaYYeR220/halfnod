import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { El } from '@halfnod/engine';
import { CMD, ITEM, completionsFor, keyboardItems, rowColMenu, selectOptions, typeable } from '../src/lib/play/menus';
import { nextMove } from '../src/lib/play/oracle';
import { HERO_TASK_ID, groupBySite, isCandidate, type PackIndex, type PackTask } from '../src/lib/play/pack';
import { LOOPS_BEFORE_PAUSE, PlaySession } from '../src/lib/play/session';

const PACK = join(__dirname, '..', 'public', 'playground');
const index = JSON.parse(readFileSync(join(PACK, 'index.json'), 'utf8')) as PackIndex;
const load = (id: string) => JSON.parse(readFileSync(join(PACK, id, 'task.json'), 'utf8')) as PackTask;
const hero = load(HERO_TASK_ID);
const I = 1000;

function session(task: PackTask = hero, mode: 'halfnod' | 'rowcol' = 'halfnod') {
  const clock = { t: 5_000_000 };
  const s = new PlaySession({ task, mode, intervalMs: I, now: () => clock.t, landedMs: 50, skipMs: 50 });
  /** Moves the clock into the middle of the next highlight of `index` at the current level. */
  const toItem = (index: number) => {
    const st = s.scanState();
    const k = Math.floor((clock.t - st.startedAt) / I);
    clock.t = st.startedAt + (k + ((index - st.index + st.level.length) % st.level.length)) * I + I / 2;
  };
  return { s, clock, toItem };
}

describe('PlaySession', () => {
  it('says "Not this one" on a wrong element, counts the steps and scans on from the top', () => {
    const { s, clock, toItem } = session();
    const level = s.scanState().level;
    const wrong = level.findIndex((it) => it.kind === 'element' && !it.elId?.includes('642'));
    expect(wrong).toBeGreaterThanOrEqual(0);
    toItem(wrong);
    const r = s.press(clock.t);
    expect(r).toMatchObject({ kind: 'selected', outcome: 'wrong' });
    expect(s.events.at(-1)).toMatchObject({ kind: 'wrong', text: 'Not this one.' });
    expect(s.counts.perStep[0]).toBe(wrong + 1);
    expect(s.scanState().path).toEqual([]);
    expect(s.flowKind).toBe('main');
    expect(s.stepModel.index).toBe(0);
  });

  it('picks what was lit when the switch was pressed, even when the press arrives late', () => {
    const { s, clock, toItem } = session();
    const want = nextMove(s);
    expect(want.kind).toBe('press');
    if (want.kind !== 'press') return;
    toItem(want.index);
    const pressedAt = clock.t;
    clock.t += 700; // the press reaches the page in the next highlight
    s.tick();
    expect(s.scanState().index).not.toBe(want.index);
    const r = s.press(pressedAt);
    expect(r.kind).toBe('descended');
    if (r.kind === 'descended') expect(r.item.id).toBe(s.mainMenuItems[want.index].id);
    expect(s.counts.perStep[0]).toBe(want.index + 1);
  });

  it(`pauses after ${LOOPS_BEFORE_PAUSE} loops without a press, counting every position shown, and a press resumes`, () => {
    const { s, clock } = session();
    const n = s.scanState().level.length;
    const before = s.counts.steps;
    clock.t += LOOPS_BEFORE_PAUSE * n * I + 10;
    s.tick();
    expect(s.paused).toBe(true);
    expect(s.pausedByUser).toBe(false);
    expect(s.counts.steps - before).toBe(LOOPS_BEFORE_PAUSE * n);
    expect(s.events.at(-1)?.kind).toBe('paused');
    expect(s.press(clock.t)).toEqual({ kind: 'resumed' });
    expect(s.paused).toBe(false);
    expect(s.counts.presses).toBe(1);
  });

  it('stops counting while paused by hand', () => {
    const { s, clock } = session();
    clock.t += 2.5 * I;
    s.togglePause();
    expect(s.pausedByUser).toBe(true);
    const at = s.counts.steps;
    clock.t += 20 * I;
    s.tick();
    expect(s.liveSteps()).toBe(at);
    s.togglePause();
    expect(s.paused).toBe(false);
    expect(s.pausedByUser).toBe(false);
    expect(s.counts.presses).toBe(0);
  });

  it('starts Halfnod at the goal said once (2 steps) and row-column at 0', () => {
    expect(session(hero, 'halfnod').s.counts.steps).toBe(2);
    expect(session(hero, 'rowcol').s.counts.steps).toBe(0);
  });

  it('opens value chips for a text field in Halfnod and the keyboard in row-column', () => {
    for (const mode of ['halfnod', 'rowcol'] as const) {
      const { s, clock, toItem } = session(hero, mode);
      for (let i = 0; i < 200 && !(s.stepModel.index === 1 && s.flowKind !== 'main' && s.flowKind !== 'landed'); i++) {
        s.tick();
        const m = nextMove(s);
        if (m.kind === 'press') {
          toItem(m.index);
          s.press(clock.t);
        } else clock.t += 60;
      }
      expect(s.flowKind).toBe(mode === 'halfnod' ? 'chips' : 'keyboard');
      if (mode === 'halfnod') expect(s.scanState().level.map((it) => it.label)).toEqual(['Paris', '2', 'Keyboard…', 'Cancel']);
    }
  });

  it('skips a step whose target scanners cannot reach, charging the benchmark cost the same for both modes', () => {
    const task = load(index.tasks.find((t) => load(t.taskId).steps[0].bench.unreachable !== null)!.taskId);
    for (const mode of ['halfnod', 'rowcol'] as const) {
      const { s } = session(task, mode);
      expect(s.flowKind).toBe('skipped');
      expect(s.counts.perStep[0]).toBe(task.steps[0].bench.rowcol);
      expect(task.steps[0].bench.halfnod).toBe(task.steps[0].bench.rowcol);
      expect(s.events.at(-1)?.text).toMatch(/same for both modes/);
    }
  });
});

describe('menus', () => {
  const el = (id: string, x: number, y: number): El => ({ id, tag: 'a', text: id, bbox: [x, y, 50, 20], clickable: true });

  it('puts "Next page" right after the rows of a row-column page', () => {
    const menu = rowColMenu([[el('a', 0, 0), el('b', 60, 0)], [el('c', 0, 40)]], 0, 3);
    expect(menu.map((it) => it.id)).toEqual(['row:1', 'row:2', CMD.nextPage, CMD.pause]);
    expect(menu[0].label).toBe('Row 1: a · b');
    expect(rowColMenu([[el('a', 0, 0)]], 0, 1).map((it) => it.id)).toEqual(['row:1', CMD.pause]);
  });

  it('nests the letter grid under one item when completions show, as the benchmark counts it', () => {
    expect(keyboardItems([]).slice(0, 7).every((it) => it.id.startsWith('kb:row:'))).toBe(true);
    const withComps = keyboardItems(['paris', 'park']);
    expect(withComps.map((it) => it.id)).toEqual(['comp:0', 'comp:1', ITEM.kbLetters, ITEM.kbDelete, ITEM.kbCancel]);
    expect(withComps[2].children).toHaveLength(7);
  });

  it('completes the word being typed from the goal words, first k in goal order', () => {
    const vocab = ['reserve', 'table', 'restaurant', 'rated', 'paris', 'Paris', '2'];
    expect(completionsFor('', vocab)).toEqual([]);
    expect(completionsFor('re', vocab)).toEqual(['reserve', 'restaurant']);
    expect(completionsFor('table r', vocab)).toEqual(['reserve', 'restaurant', 'rated']);
    expect(completionsFor('table ', vocab)).toEqual([]);
    expect(completionsFor('PA', vocab)).toEqual(['paris']);
  });

  it('types what the keyboard has: lowercase, no accents, no commas', () => {
    expect(typeable('Big Sur, CA')).toBe('big sur ca');
    expect(typeable('  Kraków  05/22/2023 ')).toBe('krakow 05/22/2023');
  });

  it('lists a select as option chunks with the value where its text has it', () => {
    expect(selectOptions('Any 1 adult 2 adults 3 adults', '2 adults')).toContain('2 adults');
  });
});

describe('playground pack', () => {
  it('groups the tasks by site with the hero task first', () => {
    const groups = groupBySite(index.tasks);
    expect(groups[0].tasks[0].taskId).toBe(HERO_TASK_ID);
    expect(groups.reduce((a, g) => a + g.tasks.length, 0)).toBe(20);
  });

  it('is trimmed, stamped with the measured costs and carries every candidate probability', () => {
    let bytes = 0;
    for (const t of index.tasks) {
      const task = load(t.taskId);
      expect(task.format).toBe('halfnod-play/1');
      expect(task.steps.reduce((a, s) => a + s.bench.rowcol, 0)).toBe(task.bench.rowcol);
      expect(task.steps.reduce((a, s) => a + s.bench.halfnod, 0) + task.sayGoal.voiceSteps).toBe(task.bench.halfnod);
      expect(t.bench).toEqual({ rowcol: task.bench.rowcol, halfnod: task.bench.halfnod });
      task.steps.forEach((s, i) => expect(task.predictionsSaygoal[i].p?.length).toBe(s.els.filter(isCandidate).length));
      for (const f of readdirSync(join(PACK, t.taskId))) bytes += statSync(join(PACK, t.taskId, f)).size;
    }
    expect(bytes).toBeLessThan(15e6);
  });

  it('blurs the person on the hero screenshots', () => {
    expect(hero.shots[0].redact).toEqual([[1076, 166, 50, 50]]);
    expect(hero.shots[1].redact).toContainEqual([326, 400, 384, 22]);
  });
});
