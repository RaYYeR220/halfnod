import Link from 'next/link';
import { NUMBERS } from '../../../data/numbers';
import type { Op } from '../../../lib/site/numbers';
import { one, percent, times, whole } from '../../../lib/site/format';
import { Ladder } from './ladder';

const b = NUMBERS.benchmark;
const { linear, rowcol, spoken, full } = b.methods;

function Pair({ op }: { op: Op }) {
  return (
    <div className="pair">
      <span className="from">{one(rowcol.perOp[op].mean)}</span>
      <span className="ar" aria-hidden="true">
        →
      </span>
      <span className="sr-only">to</span>
      <span className="to">{one(spoken.perOp[op].mean)}</span>
    </div>
  );
}

export function Measured() {
  return (
    <section className="sec band" id="measured" aria-labelledby="m-h">
      <div className="wrap">
        <div className="head reveal">
          <h2 id="m-h">Measured, not promised.</h2>
          <p className="lede">
            {b.tasks} real tasks on {b.sites} websites the model never saw (Mind2Web, {whole(b.steps)} steps), replayed with every method. Steps
            per task, mean; one step is about one second.
          </p>
        </div>
        <Ladder />
        <div className="ladder-note reveal">
          <span>
            Dashed line: row-column scanning today. Lower is fewer steps. One-by-one item scanning, the other common default, takes{' '}
            {whole(linear.mean)}.
          </span>
          <span>So we tell people to say the goal, or let a helper set it. Never to type it.</span>
        </div>

        <div className="facts reveal" role="group" aria-label="Per action, row-column against Halfnod with the goal spoken">
          <div className="fact">
            <span className="k2">One click</span>
            <Pair op="CLICK" />
            <p>steps, row-column against Halfnod with the goal spoken.</p>
          </div>
          <div className="fact">
            <span className="k2">Typing a value (a city, a date)</span>
            <Pair op="TYPE" />
            <p>
              steps. With the full sentence known the median is {whole(full.perOp.TYPE.median)}, because a value card types the whole word.
            </p>
          </div>
          <div className="fact">
            <span className="k2">Choosing an option</span>
            <Pair op="SELECT" />
            <p>steps in a dropdown or a list.</p>
          </div>
        </div>
        <div className="wide reveal">
          <div>
            <span className="k2">When presses come late</span>
            <p>
              With {percent(b.noise.high)} of presses mistimed, about the timing-error rate measured for people with cerebral palsy (
              <a href="https://kpronline.com/files/Evaluation-of-an-adaptive-row-column-scanning-system.pdf">Simpson et al., 2006</a>), row-column scanning takes <b className="num">{whole(rowcol.noisy)}</b> steps per task
              and Halfnod with a spoken goal <b className="num">{whole(spoken.noisy)}</b>.
            </p>
            <div className="split">
              <span>Where the {whole(spoken.mean)} go:</span>
              <span>
                saying the goal <b>{whole(spoken.parts.goal)}</b>
              </span>
              <span>
                clicks <b>{one(spoken.parts.click)}</b>
              </span>
              <span>
                typing <b>{one(spoken.parts.type)}</b>
              </span>
              <span>
                options <b>{one(spoken.parts.select)}</b>
              </span>
            </div>
          </div>
          <div>
            <span className="k2">What compresses our number</span>
            <p>
              A quarter of benchmark steps ({percent(b.unreachable.share)}) target things a standard scanner can&apos;t reach as a single item,
              like custom clickable boxes. Every method is charged the same full-page scan for those, so the gap above is smaller than it is in
              practice: on reachable steps only, a spoken goal takes {times(spoken.reachable.timesFewer)} fewer steps than row-column.
            </p>
          </div>
        </div>
        <Link className="more reveal" href="/bench">
          Read the benchmark, method and raw JSON{' '}
          <span className="arr" aria-hidden="true">
            →
          </span>
        </Link>
      </div>
    </section>
  );
}
