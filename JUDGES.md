# Reviewing Halfnod in five minutes

Halfnod lets someone who can press only one button browse any website: it predicts the next action, arranges the scan so that action is one or two steps away, takes the goal by voice on the phone, and turns the phone into a wireless switch.

## The five minutes

**1. The result, one table (1 min).** Open [README → Measured results](README.md#measured-results). With the goal spoken, a Mind2Web task takes <!-- numbers:voice-web -->79.0<!-- /numbers:voice-web --> scan steps instead of <!-- numbers:rc-web -->186.3<!-- /numbers:rc-web --> (<!-- numbers:voice-x-web -->2.36×<!-- /numbers:voice-x-web --> fewer, about <!-- numbers:voice-min-web -->1.3<!-- /numbers:voice-min-web --> instead of <!-- numbers:rc-min-web -->3.1<!-- /numbers:rc-min-web --> minutes). The same table shows where it does not help: no goal is barely better than a plain scan tree, and typing the goal with the switch is worse than row-column. The same numbers on the site: <https://halfnod.vercel.app/bench>. Every table of the benchmark: [bench/results/summary.md](bench/results/summary.md).

**2. The phone switch, nothing to install (1 min).** On a computer open <https://halfnod.vercel.app/switch/latency>, scan the code with your phone, and press when the box lights up. The page shows how late presses reach the computer and how the clock sync places them. This is the same link the extension uses: each press carries the phone's timestamp, so a late press still selects what was lit when you pressed. The phone page on its own is <https://halfnod.vercel.app/switch>; it asks for a pairing code from the extension.

**3. The playground (1 min).** Open <https://halfnod.vercel.app/play>, press **Start** and be the switch: Space when the highlight is on what the task needs. It is a real Mind2Web task on its real pages. The result card puts your steps next to the measured ones; then try the same task with standard row-column scanning. **Watch it** runs the perfect presser.

**4. The negative control (1 min, needs Node 24 and pnpm).** The same test harness, where an ordinary shop page asks the ranking API, must send nothing from a page with a password field and nothing in row-column mode:

```sh
git clone https://github.com/RaYYeR220/halfnod && cd halfnod
pnpm install
pnpm -F extension e2e -g "password field|row-column mode never asks"
```

Both tests count the requests that reach a stand-in ranking API and expect zero ([`apps/extension/e2e/scan.spec.ts`](apps/extension/e2e/scan.spec.ts)). The late-press test: `pnpm -F extension e2e -g "300 ms late"`. Everything: `pnpm -r test` and `pnpm -F extension e2e`.

**5. How testing shaped it (1 min).** [ITERATIONS.md](ITERATIONS.md): what we measured, what we saw, what we changed, including the two features of our own that the numbers killed (the 3-card deck and typing the goal). [CLAIMS.md](CLAIMS.md) gives every claim an evidence tier; [MOCKS.md](MOCKS.md) draws the line between real and simulated.

## If you have more time

**Load the extension (5 min).** Download the zip from the latest [release](https://github.com/RaYYeR220/halfnod/releases/latest), unzip, open `chrome://extensions`, turn on Developer mode, **Load unpacked**, pick the folder. Then:

1. Halfnod icon → **Phone switch** → **Pair phone**, scan the code with your phone.
2. Open a site, for example <https://en.wikipedia.org/wiki/Main_Page>. Press the phone once (or `Alt+Shift+H`) to turn Halfnod on.
3. When **Goal…** lights up, press, choose **Say it on your phone**, and say "open the Wikipedia article on Kraków and go to the climate section".
4. Press when the item you want is lit. A value card such as `Type "krakow" into Search Wikipedia` types the whole word in one press. Switch the popup's **Scanning** to Row-column to feel the difference.

No phone: the Space key is the switch while Halfnod is on.

**Call the ranking API.** A malformed body is refused without calling the model:

```sh
curl -s -X POST https://halfnod.vercel.app/api/rank -H 'content-type: application/json' -d '{"goal":null}'
# {"error":"invalid","detail":"prev must be a list of strings"}
```

A real ranking (one model call, a fraction of a cent, inside the daily cap):

```sh
curl -s -X POST https://halfnod.vercel.app/api/rank -H 'content-type: application/json' -d '{"goal":"find parks in arizona","prev":[],"cands":[{"idx":0,"el":{"id":"e0","tag":"input","text":"Search","placeholder":"Search by state or park","bbox":[10,10,200,30],"clickable":true}},{"idx":1,"el":{"id":"e1","tag":"a","text":"Find a park","bbox":[10,60,100,20],"clickable":true}},{"idx":2,"el":{"id":"e2","tag":"button","text":"Sign in","bbox":[300,10,60,20],"clickable":true}}]}'
```

It answers with an order, probabilities, values to type (here "Arizona" for the search field) and short action sequences. The extension sends the same shape: per control its kind, name, placeholder and box (plus role, label, input type and field name when it has them), and short descriptions of the last actions. Nothing else from the page.

**Check that the numbers are not typed by hand.** `pnpm run docs:check` re-reads the result files and fails if any number in the docs or on the website differs; `pnpm run docs --list` prints each value with its file and JSON path.

**Live sites.** [field/live-bench.md](field/live-bench.md): <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> public websites, an oracle presser, <!-- numbers:live-rc-steps -->403<!-- /numbers:live-rc-steps --> steps with row-column scanning against <!-- numbers:live-hn-steps -->153<!-- /numbers:live-hn-steps --> with Halfnod.

**Sessions with people.** Protocol: [field/PROTOCOL.md](field/PROTOCOL.md). Results: <!-- numbers:field-sessions-status -->not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)<!-- /numbers:field-sessions-status -->.

## What we do not claim

Halfnod has not been tested with switch users yet; the benchmark assumes dictation is accurate; there is no TURN relay; it is Chrome only; its scores depend on a hosted model; it is not a medical device. The full list: [CLAIMS.md → NOT-CLAIMED](CLAIMS.md#not-claimed).
