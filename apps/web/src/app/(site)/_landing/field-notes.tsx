import Link from 'next/link';
import { NUMBERS } from '../../../data/numbers';
import { one, whole } from '../../../lib/site/format';

const { field } = NUMBERS;
const both = field?.both ?? null;

/** Whole numbers stay whole; medians of an even count keep their half. */
const count = (x: number): string => (Number.isInteger(x) ? whole(x) : one(x));

function Value({ children, unit }: { children: string | null; unit?: string }) {
  return (
    <div className={children === null ? 'v num' : 'v num is-set'}>
      {children === null ? (
        <>
          <span aria-hidden="true">—</span>
          <span className="sr-only">not yet recorded</span>
        </>
      ) : (
        children
      )}
      {unit ? <small aria-hidden={children === null || undefined}>{unit}</small> : null}
    </div>
  );
}

export function FieldNotes() {
  const live = NUMBERS.live.both;
  const runs = NUMBERS.live.tasks.length * 2;
  const done = NUMBERS.live.tasks.reduce((n, t) => n + (t.rowcol.completed ? 1 : 0) + (t.halfnod.completed ? 1 : 0), 0);
  return (
    <section className="sec" id="field-notes" aria-labelledby="fn-h">
      <div className="wrap">
        <div className="head reveal">
          <div>
            <span className="pending">{field ? 'Pilot, n = 1' : 'Scripted presser, live sites'}</span>
            <h2 id="fn-h">Field notes.</h2>
          </div>
          <p className="lede">
            {field
              ? 'Pilot sessions on live websites, run by the builder: n = 1. The numbers come from the session log.'
              : `The same tasks on ${live.tasks} live websites today, with a script pressing at the right moment through the real extension. No sessions with people yet.`}
          </p>
        </div>
        <div className="notes reveal" role="group" aria-label={field ? 'Pilot results' : 'Live website results, scripted presser'}>
          <div className="note-c">
            <span className="k2">Runs finished on live sites</span>
            <Value>{field ? `${field.completed}/${field.runs}` : `${done}/${runs}`}</Value>
            <p>{field ? 'of the runs attempted' : 'both modes, every task'}</p>
          </div>
          <div className="note-c">
            <span className="k2">Scan steps, row-column</span>
            <Value>{field ? (both ? whole(both.rowcol.medianSeconds) : null) : whole(live.rowcol.steps)}</Value>
            <p>{field ? 'median seconds, same tasks' : `over ${live.tasks} tasks`}</p>
          </div>
          <div className="note-c">
            <span className="k2">Scan steps, Halfnod</span>
            <Value>{field ? (both ? whole(both.halfnod.medianSeconds) : null) : whole(live.halfnod.steps)}</Value>
            <p>{field ? 'median seconds, goal spoken once' : `${one(live.timesFewer)}× fewer, goal given once`}</p>
          </div>
          <div className="note-c">
            <span className="k2">Presses, all tasks</span>
            <Value>{field ? (both ? `${count(both.rowcol.medianPresses)} → ${count(both.halfnod.medianPresses)}` : null) : `${whole(live.rowcol.presses)} → ${whole(live.halfnod.presses)}`}</Value>
            <p>row-column against Halfnod</p>
          </div>
        </div>
        <div className="honest reveal">
          <p>
            <b>Not yet tested by people who use a switch.</b> A script that never misses is the best case for both methods. Real presses are slower and
            sometimes late; the benchmark&apos;s error model covers that, people will tell us the rest.
          </p>
          <p>Sessions with switch users, on their own setups and their own tasks, are the next step.</p>
        </div>
        <Link className="more reveal" href="/field">
          The tasks, the protocol and the per-site numbers{' '}
          <span className="arr" aria-hidden="true">
            →
          </span>
        </Link>
      </div>
    </section>
  );
}
