import { NUMBERS } from '../../../data/numbers';
import { one, whole } from '../../../lib/site/format';
import type { FieldRun } from '../../../lib/site/field';
import { repoFile } from '../../../lib/site/links';
import { pageMeta } from '../../../lib/site/meta';
import { SiteFooter } from '../_shell/footer';
import { SiteNav } from '../_shell/nav';
import { Block, PageHead } from '../_shell/page';
import { Scroll } from '../_shell/scroll';

const { field, phone, live } = NUMBERS;

export const metadata = pageMeta('/field', {
  title: 'Field notes',
  description: 'The protocol for sessions with people, with a real phone as the only switch. No sessions have been run yet; results will be logged here.',
});

const day = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'date not recorded';
const perItem = (ms: number | null): string => (ms === null ? 'changed during the session' : `${(ms / 1000).toFixed(2)} s`);
const ms = (x: number | null): string => (x === null ? '–' : whole(x));

function RunCells({ run }: { run: FieldRun | null }) {
  if (!run) {
    return (
      <>
        <td className="n">–</td>
        <td className="n">–</td>
        <td className="n">–</td>
      </>
    );
  }
  return (
    <>
      <td className="n">{run.steps}</td>
      <td className="n">{run.presses}</td>
      <td className="n">
        {one(run.seconds)}
        {run.completed ? null : <small>gave up</small>}
      </td>
    </>
  );
}

function RunHeads() {
  return (
    <>
      {['Steps', 'Presses', 'Seconds', 'Steps', 'Presses', 'Seconds'].map((h, i) => (
        <th key={i} scope="col" className="n">
          {h}
        </th>
      ))}
    </>
  );
}

function Sessions() {
  if (!field) {
    return (
      <div className="prose">
        <p>
          <b>No session has been logged yet.</b> Each run will show here with its steps, presses and seconds, row-column next to Halfnod, finished or
          given up. Until then there is nothing to report, so there is nothing on this page that looks like a result.
        </p>
      </div>
    );
  }
  return (
    <>
      {field.sessions.map((s) => (
        <Scroll key={s.file} label={`Session of ${day(s.exportedAt)}`}>
          <table>
            <caption>
              {day(s.exportedAt)} · time per item {perItem(s.intervalMs)}, from the timing check
            </caption>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>
                  Website
                </th>
                <th scope="colgroup" colSpan={3} className="n">
                  Row-column
                </th>
                <th scope="colgroup" colSpan={3} className="n">
                  Halfnod
                </th>
                <th scope="col" rowSpan={2}>
                  Goal given by
                </th>
              </tr>
              <tr>
                <RunHeads />
              </tr>
            </thead>
            <tbody>
              {s.sites.map((x) => (
                <tr key={x.host}>
                  <th scope="row">{x.host}</th>
                  <RunCells run={x.rowcol} />
                  <RunCells run={x.halfnod} />
                  <td>{x.halfnod?.goalFrom ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      ))}
      <p className="fine">
        {field.completed} of {field.runs} runs finished. The last run of each mode per website; files:{' '}
        {field.sessions.map((s, i) => (
          <span key={s.file}>
            {i ? ', ' : ''}
            <a href={repoFile(`field/sessions/${s.file}`)}>{s.file}</a>
          </span>
        ))}
        .
      </p>
    </>
  );
}

/** The four numbers the landing shows, or empty places for them. */
function Totals() {
  const both = field?.both ?? null;
  const cells = [
    { name: 'Websites done both ways', value: both ? String(both.sites) : null, note: 'the only ones compared' },
    { name: 'Steps', value: both ? `${whole(both.rowcol.steps)} → ${whole(both.halfnod.steps)}` : null, note: 'row-column → Halfnod, all of them' },
    { name: 'Presses', value: both ? `${whole(both.rowcol.presses)} → ${whole(both.halfnod.presses)}` : null, note: 'row-column → Halfnod' },
    { name: 'Seconds', value: both ? `${whole(both.rowcol.seconds)} → ${whole(both.halfnod.seconds)}` : null, note: 'row-column → Halfnod' },
  ];
  return (
    <dl className="facts-row">
      {cells.map((c) => (
        <div key={c.name}>
          <dt>{c.name}</dt>
          <dd className={c.value === null ? 'is-empty' : undefined}>
            {c.value ?? (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">not yet recorded</span>
              </>
            )}
          </dd>
          <dd>{c.note}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function FieldPage() {
  return (
    <>
      <SiteNav current="/field" />
      <main id="main">
        <PageHead title="Field notes." tag={field ? 'Pilot, n = 1' : 'No sessions with people yet'}>
          {field
            ? 'Halfnod on live websites, with a real phone as the only switch. One participant so far, the builder. Every number below comes from the session log.'
            : 'Halfnod has run on live websites with a script pressing through the real extension (numbers on the benchmark page). Sessions with people have not been run yet; this page lays out the protocol they will follow, and the numbers will land here as they are logged.'}
        </PageHead>

        <Block id="honest" title="What this is">
          <div className="prose">
            <p>
              <b>No sessions with people have been run yet.</b> So far Halfnod has been measured on the Mind2Web benchmark with a simulated presser,
              and on six live websites with a script pressing through the real extension.
            </p>
            <p>
              Neither says how much it helps the people it is for. That needs switch users, their own setups and their own tasks: the protocol below
              is how those sessions will run, and their numbers will be logged here as they are.
            </p>
          </div>
        </Block>

        <Block id="sessions" title="Sessions" note="Each task is done twice: once with standard row-column scanning, once with Halfnod.">
          <Totals />
          <div style={{ marginTop: 32 }}>
            <Sessions />
          </div>
        </Block>

        <Block
          id="phone"
          title="Phone switch latency"
          note="How late a press reaches the computer. Halfnod corrects for it: a late press still selects what was lit when the finger went down."
        >
          {phone ? (
            <>
              <Scroll label="Phone switch latency">
                <table>
                  <caption>Milliseconds, from the latency page</caption>
                  <thead>
                    <tr>
                      <th scope="col">Measured</th>
                      <th scope="col" className="n">
                        Presses
                      </th>
                      <th scope="col" className="n">
                        Delay, median
                      </th>
                      <th scope="col" className="n">
                        Delay, 90th percentile
                      </th>
                      <th scope="col" className="n">
                        Round trip, median
                      </th>
                      <th scope="col" className="n">
                        Reaction, median
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {phone.map((p) => (
                      <tr key={p.file}>
                        <th scope="row">{day(p.recordedAt)}</th>
                        <td className="n">{p.presses}</td>
                        <td className="n">{ms(p.lagMs.median)}</td>
                        <td className="n">{ms(p.lagMs.p90)}</td>
                        <td className="n">{ms(p.rttMs.median)}</td>
                        <td className="n">{ms(p.reactionMs.median)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
              <p className="fine">
                Measure your own phone on the <a href="/switch/latency">latency page</a>.
              </p>
            </>
          ) : (
            <div className="prose">
              <p>
                <b>Not measured on a real phone yet.</b> The median and the 90th percentile land here. You can measure your own phone now on the{' '}
                <a href="/switch/latency">latency page</a>; nothing to install.
              </p>
            </div>
          )}
        </Block>

        <Block id="protocol" title="The protocol" note="Short version. The full one, with the start address and the goal sentence of every task, is in the repository.">
          <div className="prose">
            <ol>
              <li>A timing check sets the time per item from the participant&apos;s own presses. It stays the same for both modes.</li>
              <li>Every run starts in a fresh Incognito window, because websites remember the last visit.</li>
              <li>Which mode goes first alternates from task to task, so that learning a website helps both equally.</li>
              <li>The phone is the only switch. In Halfnod runs the goal is said once, on the phone. In row-column runs nothing is said.</li>
              <li>A run ends with Finish task, or Give up task when it is stuck. Given-up runs are reported, not repeated.</li>
              <li>Halfnod&apos;s own session log counts presses, highlight steps and seconds. It never records what was typed or said.</li>
            </ol>
          </div>
          <div style={{ marginTop: 32 }}>
            <Scroll label="The tasks">
              <table>
                <caption>The tasks, also run by a perfect presser for the benchmark page</caption>
                <thead>
                  <tr>
                    <th scope="col">Website</th>
                    <th scope="col">Task</th>
                  </tr>
                </thead>
                <tbody>
                  {live.tasks.map((t) => (
                    <tr key={t.id}>
                      <th scope="row">{t.site}</th>
                      <td>{t.task}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          </div>
          <p className="fine">
            <a href={repoFile('field/PROTOCOL.md')}>Read the full protocol</a> · <a href="/bench#live">See the perfect presser&apos;s runs</a>
          </p>
        </Block>
      </main>
      <SiteFooter />
    </>
  );
}
