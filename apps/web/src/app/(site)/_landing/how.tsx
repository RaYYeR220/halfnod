import { NUMBERS } from '../../../data/numbers';
import { HERO } from '../../../lib/hero/task';
import { one } from '../../../lib/site/format';
import { DonePanel, PressPanel, SayPanel } from './panels';

const { rowcol, spoken } = NUMBERS.benchmark.methods;
const typing = HERO.steps.find((s) => s.op === 'TYPE')!;

export function HowItWorks() {
  return (
    <section className="sec" id="how" aria-labelledby="how-h">
      <div className="wrap">
        <div className="head reveal">
          <h2 id="how-h">Speak for intent. Press for control.</h2>
          <p className="lede">
            Halfnod reads the page and the goal you gave, then orders the scan so the likely next thing is one or two steps away. You still make
            every choice.
          </p>
        </div>
        <ol className="verbs" role="list">
          <li className="verb reveal">
            <span className="n" aria-hidden="true">
              01
            </span>
            <SayPanel />
            <h3>Say it once</h3>
            <p>Tell Halfnod what you are trying to do, in a few words, by voice. A helper can set it too. It sticks for the whole task.</p>
            <p className="d">
              Costs <b>{NUMBERS.benchmark.goal.spokenSteps} steps</b>: start, stop.
            </p>
          </li>
          <li className="verb reveal">
            <span className="n" aria-hidden="true">
              02
            </span>
            <PressPanel />
            <h3>Press when it lights</h3>
            <p>
              The highlight jumps to the group that most likely holds your next click, then into it. Likely things sit one or two steps away; the
              rest of the page is still there, a little further on.
            </p>
            <p className="d">
              One click: <b>{one(rowcol.perOp.CLICK.mean)}</b> → <b>{one(spoken.perOp.CLICK.mean)}</b> steps with the goal said.
            </p>
          </li>
          <li className="verb reveal">
            <span className="n" aria-hidden="true">
              03
            </span>
            <DonePanel />
            <h3>It&apos;s done</h3>
            <p>
              When a field needs a word, a value card offers it. One press types &quot;{typing.value}&quot; whole; the scanning keyboard is still
              there for anything else.
            </p>
            <p className="d">
              &quot;{typing.value}&quot;: <b>1</b> press, not <b>{typing.rcEntry}</b> steps letter by letter.
            </p>
          </li>
        </ol>
      </div>
    </section>
  );
}
