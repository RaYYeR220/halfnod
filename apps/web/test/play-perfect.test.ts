import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { typeable } from '../src/lib/play/menus';
import { HERO_TASK_ID, type PackIndex, type PackTask } from '../src/lib/play/pack';
import { runPerfect } from './play-presser';

const PACK = join(__dirname, '..', 'public', 'playground');
const index = JSON.parse(readFileSync(join(PACK, 'index.json'), 'utf8')) as PackIndex;
const load = (id: string) => JSON.parse(readFileSync(join(PACK, id, 'task.json'), 'utf8')) as PackTask;

/** Characters of a value the scanning keyboard does not have (the benchmark charges each as the last key, 13 steps). */
function untypeable(value: string): number {
  const kept = typeable(value).replace(/ /g, '').length;
  return value.replace(/\s/g, '').length - kept;
}

describe('a perfect presser on the playground pack', () => {
  it('reproduces the measured per-step costs of the hero task in both modes', () => {
    const task = load(HERO_TASK_ID);
    const hn = runPerfect(task, 'halfnod').session;
    const rc = runPerfect(task, 'rowcol').session;
    expect(hn.counts.perStep).toEqual([3, 4, 2, 11, 3, 5, 2]);
    expect(hn.counts.goalSteps).toBe(2);
    expect(hn.counts.steps).toBe(32);
    expect(rc.counts.perStep).toEqual([7, 46, 7, 33, 15, 10, 3]);
    expect(rc.counts.steps).toBe(121);
    expect(task.steps.map((s) => s.bench.halfnod)).toEqual(hn.counts.perStep);
    expect(task.bench.halfnod).toBe(32);
    expect(task.bench.rowcol).toBe(121);
  });

  it('shows no value card on any hero step, so its scan is exactly the benchmark tree', () => {
    expect(runPerfect(load(HERO_TASK_ID), 'halfnod').cards).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('matches row-column on every step of every task, except characters the keyboard lacks', { timeout: 60_000 }, () => {
    for (const t of index.tasks) {
      const task = load(t.taskId);
      const rc = runPerfect(task, 'rowcol').session;
      task.steps.forEach((s, i) => {
        const extra = s.bench.unreachable === null && s.op === 'TYPE' ? 13 * untypeable(s.value) : 0;
        expect(rc.counts.perStep[i] + extra, `${t.website} ${t.taskId} step ${i}`).toBe(s.bench.rowcol);
      });
    }
  });

  it('matches Halfnod on every step without value cards; value cards only add their own count', { timeout: 60_000 }, () => {
    for (const t of index.tasks) {
      const task = load(t.taskId);
      const { session, cards } = runPerfect(task, 'halfnod');
      expect(session.counts.goalSteps).toBe(task.sayGoal.voiceSteps);
      task.steps.forEach((s, i) => {
        const where = `${t.website} ${t.taskId} step ${i}`;
        if (s.op === 'TYPE' && untypeable(s.value) > 0) return;
        if (cards[i] === 0) expect(session.counts.perStep[i], where).toBe(s.bench.halfnod);
        else expect(session.counts.perStep[i], where).toBeLessThanOrEqual(s.bench.halfnod + cards[i]);
      });
    }
  });
});
