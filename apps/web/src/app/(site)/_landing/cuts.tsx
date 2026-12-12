import { NUMBERS } from '../../../data/numbers';
import { whole } from '../../../lib/site/format';

const b = NUMBERS.benchmark;

/** The deck the model gave for the first step of the hero task, with the full sentence as the goal. */
const DECK = ['Click "Restaurants"', 'Type "Paris" into Search', 'Type "Paris" into Search'];
/** Goals the model suggested for the same task from the page alone; the simulated user picked the first. */
const SUGGESTED = ['Search for hotels, restaurants, or things to do', 'Find restaurants in New York City', 'Browse hotels in Toronto'];

export function Cuts() {
  return (
    <section className="sec" id="cut" aria-labelledby="cut-h">
      <div className="wrap">
        <div className="head reveal">
          <h2 id="cut-h">What the numbers made us throw away.</h2>
          <p className="lede">Three ideas we liked, built and measured. The benchmark said no to each of them.</p>
        </div>
        <div className="cuts">
          <article className="cut reveal" aria-labelledby="cut1">
            <div>
              <span className="k2 lbl">Cut · the original design</span>
              <h3 id="cut1">A deck of three predicted actions</h3>
            </div>
            <div className="relic">
              <ol role="list">
                {DECK.map((label, i) => (
                  <li key={i} className="c">
                    <span>{label}</span>
                    <span>card {i + 1}</span>
                  </li>
                ))}
              </ol>
              <span className="cap">The model&apos;s real deck for step 1 of the task above, full sentence known. Card 1 was right.</span>
            </div>
            <div className="verdict">
              <p className="big">It never beat a well-ordered scan.</p>
              <p>
                Right here card 1 was correct, but across all {b.tasks} tasks a fixed deck of three never beat a well-ordered scan of the page. What
                survived is the value card: it does a whole field in one press when the model is confident.
              </p>
            </div>
          </article>
          <article className="cut reveal" aria-labelledby="cut2">
            <div>
              <span className="k2 lbl">Cut · guessing the goal for you</span>
              <h3 id="cut2">AI-suggested goals</h3>
            </div>
            <div className="relic">
              <ul role="list">
                {SUGGESTED.map((label, i) => (
                  <li key={label} className={i === 0 ? 'c pick' : 'c'}>
                    <span>{label}</span>
                    <span>{i === 0 ? 'picked' : 'suggested'}</span>
                  </li>
                ))}
              </ul>
              <span className="cap">Real suggestions for a task about a table in Paris.</span>
            </div>
            <div className="verdict">
              <p className="big">Worse than no goal at all.</p>
              <p>
                Suggested from the page alone, the goals named the wrong city, and a wrong goal did worse than none. The goal has to come from the
                person.
              </p>
            </div>
          </article>
          <article className="cut reveal" aria-labelledby="cut3">
            <div>
              <span className="k2 lbl">Cut · the obvious input</span>
              <h3 id="cut3">Typing the goal</h3>
            </div>
            <div className="relic">
              <div className="bigsteps">
                <span className="v">~{whole(b.goal.typedSteps)}</span>
                <span className="vs">vs {b.goal.spokenSteps}</span>
              </div>
              <span className="cap">steps to type the goal on a scanning keyboard, against saying it.</span>
            </div>
            <div className="verdict">
              <p className="big">More expensive than the whole task.</p>
              <p>
                With the goal typed first, a task takes {whole(b.methods.typed.mean)} steps, worse than plain row-column scanning (
                {whole(b.methods.rowcol.mean)}). So the goal is spoken, or set by a helper.
              </p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
