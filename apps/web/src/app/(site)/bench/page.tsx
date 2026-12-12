import type { CSSProperties } from 'react';
import { NUMBERS } from '../../../data/numbers';
import { one, percent, secs, three, times, usd, whole } from '../../../lib/site/format';
import { repoFile } from '../../../lib/site/links';
import { pageMeta } from '../../../lib/site/meta';
import { OPS, type MethodKey, type MethodNumbers, type Op } from '../../../lib/site/numbers';
import { SiteFooter } from '../_shell/footer';
import { SiteNav } from '../_shell/nav';
import { Block, PageHead } from '../_shell/page';
import { Scroll } from '../_shell/scroll';

const { benchmark: b, tuning, pilot, live, hero } = NUMBERS;
const m = b.methods;

export const metadata = pageMeta('/bench', {
  title: 'Benchmark',
  description: `${b.tasks} real web tasks replayed as single-switch scanning: ${whole(m.rowcol.mean)} scan steps per task with row-column scanning, ${whole(m.spoken.mean)} with Halfnod and the goal spoken once. Method, tables and raw results.`,
});

const SETUPS: { key: MethodKey; name: string; does: string }[] = [
  { key: 'linear', name: 'One-by-one scanning', does: 'every item in turn' },
  { key: 'rowcol', name: 'Row-column scanning', does: 'the usual default today' },
  { key: 'pageCues', name: 'Scan tree, page cues only', does: 'no model, no goal' },
  { key: 'noGoal', name: 'Halfnod, no goal', does: 'just presses' },
  { key: 'spoken', name: 'Halfnod, goal spoken once', does: 'what we claim' },
  { key: 'full', name: 'Halfnod, full sentence known', does: 'upper bound: the exact task text, for free' },
  { key: 'typed', name: 'Halfnod, goal typed with the switch', does: 'worse than row-column' },
];
const SHORT: { key: MethodKey; name: string }[] = [
  { key: 'rowcol', name: 'Row-column' },
  { key: 'noGoal', name: 'Halfnod, no goal' },
  { key: 'spoken', name: 'Halfnod, goal spoken' },
  { key: 'full', name: 'Halfnod, full sentence' },
];
const ACTIONS: Record<Op, string> = { CLICK: 'Click a link or a button', TYPE: 'Type a value', SELECT: 'Choose from a list' };
const PARTS: { key: keyof MethodNumbers['parts']; name: string }[] = [
  { key: 'goal', name: 'Giving the goal' },
  { key: 'click', name: 'Clicks' },
  { key: 'type', name: 'Typing values' },
  { key: 'select', name: 'Choosing from lists' },
];
const PART_SETUPS = SHORT.slice(0, 3);
const longest = Math.max(...PART_SETUPS.flatMap((s) => PARTS.map((p) => m[s.key].parts[p.key])));
const claim = (key: MethodKey): string | undefined => (key === 'spoken' ? 'is-claim' : undefined);
const against = (x: number): string => `${x.toFixed(2)}×`;

const chosen = pilot.models.find((x) => x.id === pilot.chosen)!;
/** A model as good as the chosen one, only dearer. */
const tied = pilot.models.find((x) => x !== chosen && x.treeSteps === chosen.treeSteps && x.usd > chosen.usd);

const FILES: { path: string; holds: string }[] = [
  { path: 'bench/results/summary.md', holds: 'every table of both iterations' },
  { path: 'bench/results/v2/test_website.json', holds: 'per-step and per-task costs behind this page' },
  { path: 'bench/results/v2/test_task.json', holds: 'the split the card threshold was chosen on' },
  { path: 'bench/results/v2/playground_tasks.json', holds: 'the playground tasks, the hero task among them' },
  { path: 'bench/results/pilot.json', holds: 'the model pilot, answer by answer' },
  { path: 'field/live-bench.json', holds: 'the live-site runs, action by action' },
  { path: 'CLAIMS.md', holds: 'every claim, its evidence and what we do not claim' },
];

export default function BenchPage() {
  return (
    <>
      <SiteNav current="/bench" />
      <main id="main">
        <PageHead title="What a press costs.">
          {b.tasks} real tasks on {b.sites} websites, {whole(b.steps)} steps, replayed as single-switch scanning with every method. Row-column
          scanning takes {one(m.rowcol.mean)} scan steps per task. Halfnod with the goal spoken once takes {one(m.spoken.mean)}:{' '}
          {times(m.spoken.timesFewer)} fewer.
        </PageHead>

        <Block id="method" title="How it is measured">
          <div className="prose">
            <p>
              The tasks come from Multimodal-Mind2Web: people doing real things on real websites, with the page and the right element recorded for
              every step. The websites in <code>{b.split}</code> were never shown to the ranker.
            </p>
            <p>
              A simulated single-switch user replays each task and presses at the right moment. We count scan steps, every highlight up to and including the one they press on,
              because each one costs the person up to about a second. A press usually lands before that second is over, so seconds here are an upper
              estimate, for both methods alike. Every step of the task counts: clicks, typed values, choices from lists, and giving
              the goal.
            </p>
            <p>
              The spoken goal is a short version of the task, lowercased and without filler words, {one(b.goal.words)} words on average. Saying it is
              charged as {b.goal.spokenSteps} steps, start and stop dictation, and the transcript is assumed correct. Real dictation will do worse.
            </p>
          </div>
        </Block>

        <Block
          id="ladder"
          title="Steps per task"
          note={`Time is at one step a second. The last two columns are ${tuning.split}, ${tuning.tasks} other tasks, where the one tuned setting was chosen.`}
        >
          <Scroll label="Steps per task, every setup">
            <table>
              <caption>
                Mean over {b.tasks} tasks of {b.split}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Setup</th>
                  <th scope="col" className="n">
                    Steps, mean
                  </th>
                  <th scope="col" className="n">
                    Median
                  </th>
                  <th scope="col" className="n">
                    Minutes
                  </th>
                  <th scope="col" className="n">
                    Presses
                  </th>
                  <th scope="col" className="n">
                    Fewer than row-column
                  </th>
                  <th scope="col" className="n">
                    Steps, {tuning.split}
                  </th>
                  <th scope="col" className="n">
                    Fewer
                  </th>
                </tr>
              </thead>
              <tbody>
                {SETUPS.map((s) => (
                  <tr key={s.key} className={claim(s.key)}>
                    <th scope="row">
                      {s.name}
                      <small>{s.does}</small>
                    </th>
                    <td className="n">{one(m[s.key].mean)}</td>
                    <td className="n">{one(m[s.key].median)}</td>
                    <td className="n">{one(m[s.key].mean / 60)}</td>
                    <td className="n">{one(m[s.key].presses)}</td>
                    <td className="n">{against(m[s.key].timesFewer)}</td>
                    <td className="n">{one(tuning.methods[s.key].mean)}</td>
                    <td className="n">{against(tuning.methods[s.key].timesFewer)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
          <p className="fine">
            “Fewer” is the row-column mean divided by the setup&apos;s mean; below 1× the setup is worse. Without a goal the model adds little over
            page cues alone. Typing the goal costs {one(b.goal.typedSteps)} steps before the task even starts. The shipped menu is the scan tree with a
            value card on top only when the model is at least {percent(b.valueCardThreshold)} sure.
          </p>
        </Block>

        <Block id="actions" title="Per action" note="Over the steps whose target a scanner can reach as an item.">
          <Scroll label="Steps per action">
            <table>
              <caption>Mean scan steps per action, {b.split}</caption>
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  {SHORT.map((s) => (
                    <th key={s.key} scope="col" className="n">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {OPS.map((op) => (
                  <tr key={op}>
                    <th scope="row">
                      {ACTIONS[op]}
                      <small>{whole(b.opCounts[op])} steps</small>
                    </th>
                    {SHORT.map((s) => (
                      <td key={s.key} className="n">
                        {one(m[s.key].perOp[op].mean)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
          <p className="fine">
            Clicks get cheap with any ranking. Typing only gets cheap when the goal holds the value: then a value card types the whole word in one
            press, and with the full sentence the median is {whole(m.full.perOp.TYPE.median)} steps.
          </p>
        </Block>

        <Block id="noise" title="When presses are mistimed" note="Nobody presses perfectly. The gap holds when some presses land on the wrong item.">
          <Scroll label="Steps per task with mistimed presses">
            <table>
              <caption>Expected steps per task, {b.split}</caption>
              <thead>
                <tr>
                  <th scope="col">Setup</th>
                  <th scope="col" className="n">
                    Perfect presser
                  </th>
                  <th scope="col" className="n">
                    {percent(b.noise.low)} mistimed
                  </th>
                  <th scope="col" className="n">
                    {percent(b.noise.high)} mistimed
                  </th>
                </tr>
              </thead>
              <tbody>
                {SHORT.map((s) => (
                  <tr key={s.key} className={claim(s.key)}>
                    <th scope="row">{s.name}</th>
                    <td className="n">{one(m[s.key].mean)}</td>
                    <td className="n">{one(m[s.key].noisyLow)}</td>
                    <td className="n">{one(m[s.key].noisy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
          <p className="fine">
            An error model, not people: each press is mistimed with that probability, and each mistake costs {b.noise.undoSteps} steps to undo and
            another try. For scale: when six people with cerebral palsy picked letters with one switch, timing errors averaged 15.3% and 14.0% in
            the two conditions, and the scan periods they chose averaged 1.55 s, so real times run longer than 1 s per step suggests (
            <a href="https://kpronline.com/files/Evaluation-of-an-adaptive-row-column-scanning-system.pdf">
              Simpson, Koester &amp; LoPresti, 2006, Technology and Disability 18:127–138
            </a>
            ).
          </p>
        </Block>

        <Block id="parts" title="Where the steps go" note="Steps per task, split by what they were spent on. The bars share one scale.">
          <Scroll label="Where a task's steps go">
            <table>
              <caption>Mean steps per task, {b.split}</caption>
              <thead>
                <tr>
                  <th scope="col">Spent on</th>
                  {PART_SETUPS.map((s) => (
                    <th key={s.key} scope="col" className="n">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PARTS.map((p) => (
                  <tr key={p.key}>
                    <th scope="row">{p.name}</th>
                    {PART_SETUPS.map((s) => {
                      const v = m[s.key].parts[p.key];
                      return (
                        <td key={s.key} className="n has-len">
                          {one(v)}
                          {v > 0 ? <span className="len" style={{ '--x': v / longest } as CSSProperties} /> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="is-total">
                  <th scope="row">Whole task</th>
                  {PART_SETUPS.map((s) => (
                    <td key={s.key} className="n">
                      {one(m[s.key].mean)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </Scroll>
        </Block>

        <Block id="unreachable" title="What no scanner could reach">
          <div className="prose">
            <p>
              In {b.unreachable.steps} of {whole(b.steps)} steps ({percent(b.unreachable.share)}) the recorded target is not something a scanner
              offers as a single item: a custom clickable box, or no target at all. Every method is charged the same full-page scan for those steps,{' '}
              {one(b.unreachable.stepsPerTask)} steps per task, and they are in every number above.
            </p>
            <p>
              That compresses the gap. Leaving those steps out, a spoken goal takes {one(m.spoken.reachable.mean)} steps per task against{' '}
              {one(m.rowcol.reachable.mean)} for row-column, {times(m.spoken.reachable.timesFewer)} fewer. We do not use that number as the headline.
            </p>
          </div>
        </Block>

        <Block id="cut" title="What lost">
          <Scroll label="Ideas that lost to the plain scan tree">
            <table>
              <caption>Mean steps per task, {b.split}</caption>
              <thead>
                <tr>
                  <th scope="col">Idea</th>
                  <th scope="col" className="n">
                    Steps
                  </th>
                  <th scope="col">Beaten by</th>
                  <th scope="col" className="n">
                    Steps
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">
                    Deck of {b.deckCards} predicted actions<small>no goal</small>
                  </th>
                  <td className="n">{one(m.deckNoGoal.mean)}</td>
                  <td>the scan tree, no goal</td>
                  <td className="n">{one(m.noGoal.mean)}</td>
                </tr>
                <tr>
                  <th scope="row">
                    Deck of {b.deckCards} predicted actions<small>goal spoken</small>
                  </th>
                  <td className="n">{one(m.deckSpoken.mean)}</td>
                  <td>the scan tree, goal spoken</td>
                  <td className="n">{one(m.spoken.mean)}</td>
                </tr>
                <tr>
                  <th scope="row">
                    Deck of {b.deckCards} predicted actions<small>full sentence</small>
                  </th>
                  <td className="n">{one(m.deckFull.mean)}</td>
                  <td>the scan tree, full sentence</td>
                  <td className="n">{one(m.full.mean)}</td>
                </tr>
                <tr>
                  <th scope="row">
                    Goals suggested by the model<small>the closest of them picked</small>
                  </th>
                  <td className="n">{one(m.suggested.mean)}</td>
                  <td>no goal at all</td>
                  <td className="n">{one(m.noGoal.mean)}</td>
                </tr>
              </tbody>
            </table>
          </Scroll>
        </Block>

        <Block
          id="pilot"
          title="Choosing the model"
          note={`${pilot.models.length} models on the same ${pilot.steps} steps of ${pilot.split}. The rule: fewest scan steps among models that answer within ${secs(pilot.maxMedianMs)} s.`}
        >
          <Scroll label="Model pilot">
            <table>
              <caption>{pilot.steps} steps, full sentence as the goal</caption>
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col" className="n">
                    Right first
                  </th>
                  <th scope="col" className="n">
                    In the top 3
                  </th>
                  <th scope="col" className="n">
                    Scan steps, mean
                  </th>
                  <th scope="col" className="n">
                    Usable answers
                  </th>
                  <th scope="col" className="n">
                    Median answer, s
                  </th>
                  <th scope="col" className="n">
                    Cost, {pilot.steps} steps
                  </th>
                </tr>
              </thead>
              <tbody>
                {pilot.models.map((x) => (
                  <tr key={x.id}>
                    <th scope="row">
                      {x.id}
                      {x.id === pilot.chosen ? <small>chosen</small> : null}
                    </th>
                    <td className="n">{percent(x.r1)}</td>
                    <td className="n">{percent(x.r3)}</td>
                    <td className="n">{three(x.treeSteps)}</td>
                    <td className="n">{percent(x.parsed)}</td>
                    <td className="n">{secs(x.medianMs)}</td>
                    <td className="n">{usd(x.usd)}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">
                    Our ranker alone<small>no model, in the browser</small>
                  </th>
                  <td className="n">{percent(pilot.ranker.r1)}</td>
                  <td className="n">{percent(pilot.ranker.r3)}</td>
                  <td className="n">{three(pilot.ranker.treeSteps)}</td>
                  <td className="n">–</td>
                  <td className="n">–</td>
                  <td className="n">–</td>
                </tr>
              </tbody>
            </table>
          </Scroll>
          <p className="fine">
            A pilot this small separates good from bad, not good from good.
            {tied ? ` ${tied.id} took as few scan steps at ${times(tied.usd / chosen.usd)} the cost.` : ''}
          </p>
        </Block>

        <Block
          id="live"
          title="On live websites"
          note="The shipped extension on public websites, driven by a script that knows the path and presses the moment the right item is lit. Real pages, real waiting; still not a person."
        >
          <Scroll label="Live websites, perfect presser">
            <table>
              <caption>One run per mode, one second per item; row-column → Halfnod</caption>
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col" className="n">
                    Steps
                  </th>
                  <th scope="col" className="n">
                    Presses
                  </th>
                  <th scope="col" className="n">
                    Seconds
                  </th>
                  <th scope="col" className="n">
                    Model answer, median s
                  </th>
                </tr>
              </thead>
              <tbody>
                {live.tasks.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">
                      {t.site}
                      <small>{t.task}</small>
                    </th>
                    <td className="n">
                      {t.rowcol.steps} → {t.halfnod.steps}
                    </td>
                    <td className="n">
                      {t.rowcol.presses} → {t.halfnod.presses}
                    </td>
                    <td className="n">
                      {whole(t.rowcol.seconds)} → {whole(t.halfnod.seconds)}
                    </td>
                    <td className="n">{t.modelMedianMs === null ? '–' : secs(t.modelMedianMs)}</td>
                  </tr>
                ))}
                <tr className="is-total">
                  <th scope="row">
                    All {live.both.tasks}
                    <small>{times(live.both.timesFewer)} fewer steps</small>
                  </th>
                  <td className="n">
                    {live.both.rowcol.steps} → {live.both.halfnod.steps}
                  </td>
                  <td className="n">
                    {live.both.rowcol.presses} → {live.both.halfnod.presses}
                  </td>
                  <td className="n">
                    {whole(live.both.rowcol.seconds)} → {whole(live.both.halfnod.seconds)}
                  </td>
                  <td className="n" />
                </tr>
              </tbody>
            </table>
          </Scroll>
          <p className="fine">Live pages change between runs, so read single tasks with care.</p>
        </Block>

        <Block
          id="reproduce"
          title="Run it yourself"
          note={`Results of ${b.date}, code at ${b.code}. Model answers are cached, so a rerun from the cache gives the same file; from an empty cache the model may answer a little differently.`}
        >
          <pre tabIndex={0} role="region" aria-label="Commands to rerun the benchmark">
            {`pnpm install
python -I bench/py/extract.py --split ${b.split}
pnpm -F bench run run --split ${b.split}
pnpm -F bench report`}
          </pre>
          <p className="fine">
            Needs Node 24, pnpm, Python 3.11 and a Venice key for uncached answers. The full list, with the ranker fit and the pilot, is in the{' '}
            <a href={`${repoFile('README.md')}#reproduce`}>README</a>. Every number on this site is read from these files; a check fails when one
            drifts.
          </p>
          <ul className="files" style={{ marginTop: 28 }}>
            {FILES.map((f) => (
              <li key={f.path}>
                <a href={repoFile(f.path)}>
                  <code>{f.path}</code>
                </a>
                <br />
                {f.holds}
              </li>
            ))}
          </ul>
          <p className="fine">
            The task on the front page, “{hero.task}”, is one of the {b.tasks}: {hero.rowcol} steps row-column, {hero.noGoal} with Halfnod and no
            goal, {hero.spoken} with the goal spoken.
          </p>
        </Block>
      </main>
      <SiteFooter />
    </>
  );
}
