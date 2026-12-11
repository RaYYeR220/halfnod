import { nextMove } from '../src/lib/play/oracle';
import type { PackTask } from '../src/lib/play/pack';
import { PlaySession } from '../src/lib/play/session';

export interface PerfectRun {
  session: PlaySession;
  /** Value cards at the top of Halfnod's menu when each step began. */
  cards: number[];
}

/**
 * A perfect presser on a fake clock: presses each wanted item in the middle of its highlight. The clock
 * moves on a little at every read, as a real one does between the parts of one press.
 */
export function runPerfect(task: PackTask, mode: 'halfnod' | 'rowcol', interval = 1000): PerfectRun {
  let t = 1_000_000;
  const now = () => (t += 0.25);
  const session = new PlaySession({ task, mode, intervalMs: interval, now, landedMs: 10, skipMs: 10 });
  const cards = new Array<number>(task.steps.length).fill(0);
  let seen = -1;
  for (let guard = 0; guard < 20_000 && !session.done; guard++) {
    session.tick();
    if (session.done) break;
    if (session.flowKind === 'landed' || session.flowKind === 'skipped') {
      t += 20;
      continue;
    }
    if (session.stepModel.index !== seen) {
      seen = session.stepModel.index;
      cards[seen] = session.mainMenuItems.filter((it) => it.kind === 'value').length;
    }
    const m = nextMove(session);
    if (m.kind === 'resume') {
      session.press(t);
      continue;
    }
    if (m.kind === 'wait') throw new Error(`stuck at step ${session.stepModel.index} in ${session.flowKind}`);
    const st = session.scanState();
    const n = st.level.length;
    const k = Math.floor((t - st.startedAt) / interval);
    const delta = (m.index - st.index + n) % n;
    t = st.startedAt + (k + delta) * interval + interval / 2;
    const r = session.press(t);
    if (r.kind === 'selected' && r.outcome === 'wrong') throw new Error(`wrong pick at step ${session.stepModel.index}: ${r.item.label}`);
  }
  if (!session.done) throw new Error('did not finish');
  return { session, cards };
}
