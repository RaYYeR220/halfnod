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
  return (
    <section className="sec" id="field-notes" aria-labelledby="fn-h">
      <div className="wrap">
        <div className="head reveal">
          <div>
            <span className="pending">{field ? 'Pilot, n = 1' : 'Results pending'}</span>
            <h2 id="fn-h">Field notes.</h2>
          </div>
          <p className="lede">
            Pilot sessions on live websites, run by the builder: n = 1.{' '}
            {field ? 'The numbers come from the session log.' : 'The numbers land here as they are logged; until then, they stay empty.'}
          </p>
        </div>
        <div className="notes reveal" role="group" aria-label={field ? 'Pilot results' : 'Pilot results, pending'}>
          <div className="note-c">
            <span className="k2">Runs finished on live sites</span>
            <Value>{field ? `${field.completed}/${field.runs}` : null}</Value>
            <p>of the runs attempted</p>
          </div>
          <div className="note-c">
            <span className="k2">Time per task, row-column</span>
            <Value unit="s">{both ? whole(both.rowcol.medianSeconds) : null}</Value>
            <p>median, same tasks</p>
          </div>
          <div className="note-c">
            <span className="k2">Time per task, Halfnod</span>
            <Value unit="s">{both ? whole(both.halfnod.medianSeconds) : null}</Value>
            <p>median, goal spoken once</p>
          </div>
          <div className="note-c">
            <span className="k2">Presses per task</span>
            <Value>{both ? `${count(both.rowcol.medianPresses)} → ${count(both.halfnod.medianPresses)}` : null}</Value>
            <p>row-column against Halfnod{both ? ', median' : ''}</p>
          </div>
        </div>
        <div className="honest reveal">
          <p>
            <b>The builder is not a switch user.</b> These sessions check that Halfnod works on real, live websites, outside the benchmark. They are
            not evidence of how much it helps the people it is for.
          </p>
          <p>
            That needs switch users, their own setups and their own tasks. The session log records times and presses; it never records what was typed
            or said.
          </p>
        </div>
        <Link className="more reveal" href="/field">
          Read the protocol and the sessions{' '}
          <span className="arr" aria-hidden="true">
            →
          </span>
        </Link>
      </div>
    </section>
  );
}
