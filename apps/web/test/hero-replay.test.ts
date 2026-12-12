import { describe, expect, it } from 'vitest';
import { Replay, finalReadout } from '../src/lib/hero/replay';
import { HERO, type Regime } from '../src/lib/hero/task';

/** A replay on a clock that moves by what tick() asks for. */
function play(regime: Regime = 'say') {
  let t = 0;
  const replay = new Replay(HERO, () => t);
  if (regime !== 'say') replay.setRegime(regime);
  const beat = () => void (t += replay.tick());
  const until = (done: () => boolean) => {
    for (let i = 0; i < 2000 && !done(); i++) beat();
    expect(done()).toBe(true);
  };
  return { replay, beat, until };
}

describe('hero replay', () => {
  it.each([
    ['say', HERO.totals.say],
    ['full', HERO.totals.full],
  ] as const)('left alone, ends on the measured totals (%s)', (regime, total) => {
    const { replay, until } = play(regime);
    const landed = new Map<number, number>();
    until(() => {
      if (replay.phase === 'done') landed.set(replay.index, replay.count);
      return replay.phase === 'end';
    });
    expect([...landed.values()]).toEqual(HERO.steps.map((s) => s.reg[regime].steps));
    expect(replay.readout()).toMatchObject({ halfnod: total, rowcol: HERO.totals.rowcol, now: { kind: 'end', you: false } });
    until(() => replay.phase === 'intro');
    expect(replay.readout().rowcol).toBe(0);
  });

  it('counts saying the goal before the first action', () => {
    const { replay } = play();
    expect(replay.readout()).toMatchObject({ halfnod: HERO.dictation, rowcol: 0, halfnodNote: `goal said: ${HERO.dictation} steps`, cards: null });
    replay.setRegime('full');
    expect(replay.readout().halfnod).toBe(0);
  });

  it('takes a visitor as the switch: the right press goes on, a wrong one only costs time', () => {
    const { replay, beat, until } = play();
    expect(replay.press()).toBe('wait');
    beat();
    expect(replay.lit).toBe(replay.wanted);
    expect(replay.press()).toBe('group');
    expect(replay.lit).not.toBe(replay.wanted);
    expect(replay.press()).toBe('miss');
    expect(replay.readout().now).toEqual({ kind: 'wrong' });
    until(() => replay.lit === replay.wanted);
    expect(replay.press()).toBe('done');
    expect(replay.readout().you).toBe(true);

    until(() => replay.index === 1 && replay.lit === replay.wanted);
    while (replay.phase === 'scan') {
      until(() => replay.lit === replay.wanted);
      replay.press();
    }
    expect(replay.phase).toBe('value');
    expect(replay.readout().cards?.items[0]).toEqual({ kind: 'value', label: 'Type "Paris" into Search', lit: true });
    expect(replay.press()).toBe('typed');
    expect(replay.readout().cards).toEqual({ typed: true, items: [{ kind: 'value', label: 'Type "Paris" into Search', lit: false }] });
  });

  it('takes over again when the visitor leaves', () => {
    const { replay, beat, until } = play();
    beat();
    replay.press();
    expect(replay.mode).toBe('you');
    until(() => replay.mode === 'auto');
    until(() => replay.phase === 'end');
  });

  it('keeps the still for reduced motion on the value card, with honest counts', () => {
    const { replay } = play();
    replay.decisive();
    const before = HERO.steps[0];
    const step = HERO.steps[1];
    expect(replay.readout()).toMatchObject({
      halfnod: HERO.dictation + before.reg.say.steps + step.reg.say.steps,
      now: { kind: 'action', n: 2, action: step.action, card: true },
    });
    expect(replay.readout().rowcol).toBeLessThan(before.rowcol + step.rowcol);
    replay.stepOnce();
    expect(replay.typed).toBe(true);
  });

  it('tells the whole task in the no-JavaScript readout', () => {
    expect(finalReadout(HERO)).toMatchObject({ halfnod: HERO.totals.say, rowcol: HERO.totals.rowcol });
  });
});
