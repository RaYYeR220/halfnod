# How testing shaped the build

Halfnod changed several times because a measurement said so. This is the record, in order: what we tested, what we saw, and what we changed. Numbers are written from the result files by [`scripts/render-docs.ts`](scripts/render-docs.ts); "test_website" and "test_task" are Multimodal-Mind2Web splits, and a step is one scan interval.

## I1. What to count

- **Tested.** How single-switch speed-ups are usually reported: steps per click, with a presser who never misses.
- **Saw.** In our own numbers, a click with the whole task sentence as the goal took <!-- numbers:v1-click-full-web -->4.0<!-- /numbers:v1-click-full-web --> steps against <!-- numbers:v1-click-rc-web -->19.1<!-- /numbers:v1-click-rc-web --> for row-column scanning, <!-- numbers:v1-click-x-web -->4.8×<!-- /numbers:v1-click-x-web --> fewer, yet a whole task was only <!-- numbers:v1-full-x-web -->2.72×<!-- /numbers:v1-full-x-web --> faster. Typing values and steps no scanner can reach do not shrink with a better ranking, and per-click numbers hide that.
- **Changed.** We count whole tasks: every click, every typed value, every choice from a list, the cost of giving the goal, and a model of mistimed presses.

## I2. A leak in our own extraction

- **Tested.** An audit of the extractor that turns Mind2Web pages into scan candidates.
- **Saw.** It kept the correct element even when that element failed our interactive-element filter. "The one element that should not be here" was a perfect tell on <!-- numbers:leak-pct-task -->10.7%<!-- /numbers:leak-pct-task --> of `test_task` steps and <!-- numbers:leak-pct-web -->21.7%<!-- /numbers:leak-pct-web --> of `test_website` steps that have a target.
- **Changed.** One candidate filter for every method. A target outside it makes the step unreachable; unreachable steps are charged identically to every method and reported on their own (<!-- numbers:unreach-web -->256<!-- /numbers:unreach-web --> of <!-- numbers:web-steps -->1019<!-- /numbers:web-steps --> `test_website` steps).

## I3. Fitting the ranker

- **Tested.** Hand-set feature weights against a conditional logit fitted on <!-- numbers:rk-train-steps -->1802<!-- /numbers:rk-train-steps --> train steps, scored on <!-- numbers:rk-eval-steps -->1122<!-- /numbers:rk-eval-steps --> `test_task` steps.
- **Saw.** The right element ranked first: <!-- numbers:rk-goal-r1-default -->0.200<!-- /numbers:rk-goal-r1-default --> → <!-- numbers:rk-goal-r1-fit -->0.209<!-- /numbers:rk-goal-r1-fit --> with a goal; in the top ten: <!-- numbers:rk-goal-r10-default -->0.587<!-- /numbers:rk-goal-r10-default --> → <!-- numbers:rk-goal-r10-fit -->0.671<!-- /numbers:rk-goal-r10-fit -->. Without a goal, ranked first: <!-- numbers:rk-nogoal-r1-default -->0.059<!-- /numbers:rk-nogoal-r1-default --> → <!-- numbers:rk-nogoal-r1-fit -->0.118<!-- /numbers:rk-nogoal-r1-fit -->.
- **Changed.** The fitted weights ship in the extension ([`packages/engine/src/rank/`](packages/engine/src/rank/)), with context features we added along the way: goal words not used yet, nearness to the last action, the submit button right after a text entry, action words, and the top of the page on a task's first step.

## I4. Which model

- **Tested.** <!-- numbers:pilot-models -->5<!-- /numbers:pilot-models --> hosted models on the same <!-- numbers:pilot-steps -->40<!-- /numbers:pilot-steps --> `test_task` steps, with the rule fixed in advance: <!-- numbers:pilot-rule -->“recommended = lowest mean_tree_steps among models with median_ms <= 2500”<!-- /numbers:pilot-rule -->.
- **Saw.** `openai-gpt-6-luna`: <!-- numbers:pilot-luna-steps -->3.225<!-- /numbers:pilot-luna-steps --> mean scan-tree steps against <!-- numbers:pilot-feature-steps -->4.325<!-- /numbers:pilot-feature-steps --> for the feature ranker alone. `gemini-3-5-flash-lite` tied (<!-- numbers:pilot-gemini-steps -->3.225<!-- /numbers:pilot-gemini-steps -->) at <!-- numbers:pilot-gemini-cost-x -->5.1×<!-- /numbers:pilot-gemini-cost-x --> the cost. `qwen-4-35b-a3b` returned <!-- numbers:pilot-qwen-malformed -->2<!-- /numbers:pilot-qwen-malformed --> unreadable answers. `mistral-small-3-2-24b-instruct` took a median <!-- numbers:pilot-mistral-s -->3.4<!-- /numbers:pilot-mistral-s --> s per answer.
- **Changed.** `openai-gpt-6-luna` became the default. Any unreadable, refused or late answer falls back to the local ranking; the unreadable answers in the pilot exercised that path before it mattered. Mistral was dropped as too slow for a scan that moves every second.

Full table: [CLAIMS.md](CLAIMS.md) R10 and [`bench/results/pilot.json`](bench/results/pilot.json).

## I5. Benchmark, iteration 1

- **Tested.** <!-- numbers:v1-methods -->10<!-- /numbers:v1-methods --> methods on <!-- numbers:v1-web-tasks -->142<!-- /numbers:v1-web-tasks --> `test_website` tasks and the `test_task` split: linear and row-column scanning, scan trees on page cues and on MindAct scores, and Halfnod's tree and 3-card deck with no goal, a goal picked from the model's suggestions, and the whole task sentence.
- **Saw.**
  - The whole task sentence gave <!-- numbers:v1-full-x-web -->2.72×<!-- /numbers:v1-full-x-web --> fewer steps than row-column, but that hands over the task for free. With no goal, Halfnod (<!-- numbers:v1-nogoal-x-web -->1.50×<!-- /numbers:v1-nogoal-x-web -->) was barely ahead of a tree on page cues alone (<!-- numbers:v1-prior-x-web -->1.47×<!-- /numbers:v1-prior-x-web -->). The goal is the whole game.
  - Goals suggested by the model hurt: <!-- numbers:v1-pick-web -->131.0<!-- /numbers:v1-pick-web --> steps per task against <!-- numbers:v1-nogoal-web -->124.4<!-- /numbers:v1-nogoal-web --> with no goal, with a mean word overlap of <!-- numbers:v1-pick-jaccard-web -->0.09<!-- /numbers:v1-pick-jaccard-web --> to the real task. For <!-- numbers:la-task -->“Find Italian restaurants in New York City near Central Park.”<!-- /numbers:la-task --> the closest suggestion was <!-- numbers:la-goal -->“Find restaurants in Los Angeles”<!-- /numbers:la-goal -->.
  - Our 3-card deck lost to the plain tree in every goal regime, by <!-- numbers:v1-deck-gap -->1.2–11.9<!-- /numbers:v1-deck-gap --> steps per task: a miss costs more than a hit saves. The model's short sequences of actions finished only <!-- numbers:v1-macro-pct-web -->3.5%<!-- /numbers:v1-macro-pct-web --> of reachable clicks.
  - Three bugs: Mind2Web element ids change between steps, so sequences now match elements by tag, text and box; identical requests sent at the same moment got different answers, so they now share one answer; value extraction took "92" out of "S92" and now takes whole tokens only.
- **Changed.** Suggested goals were dropped. Iteration 2 would measure realistic ways for a switch user to give the goal.

## I6. End-to-end tests of the extension

- **Tested.** The built extension in Chromium on fixture pages, with a stand-in for the ranking API and a stand-in phone page that uses the real phone link code.
- **Saw.** A slow first frame swallowed the first card's highlight, so a press at the right time could miss. The scanning keys were captured even while Halfnod was paused, so you could not type into a field.
- **Changed.** Each menu's clock now starts at its first paint. Keys are taken only while Halfnod is active. A test now checks that a page with a password field makes no request to the ranking API at all ([`apps/extension/e2e/scan.spec.ts`](apps/extension/e2e/scan.spec.ts)).

## I7. Benchmark, iteration 2

- **Tested.** Two realistic ways to give the goal: typing a short goal on the scanning keyboard with a completion row, or saying it (counted as <!-- numbers:voice-entry-steps -->2<!-- /numbers:voice-entry-steps --> steps). And a deck that shows only cards above a confidence threshold, chosen on `test_task` and frozen for `test_website`.
- **Saw.**
  - Typing the goal costs <!-- numbers:typed-entry-web -->265.3<!-- /numbers:typed-entry-web --> steps on its own, more than a whole row-column task (<!-- numbers:rc-web -->186.3<!-- /numbers:rc-web -->): <!-- numbers:typed-web -->342.3<!-- /numbers:typed-web --> steps per task, <!-- numbers:typed-x-web -->0.54×<!-- /numbers:typed-x-web --> of row-column's speed.
  - Saying it: <!-- numbers:voice-web -->79.0<!-- /numbers:voice-web --> steps per task, <!-- numbers:voice-x-web -->2.36×<!-- /numbers:voice-x-web --> fewer than row-column.
  - The gated deck at <!-- numbers:tau -->0.50<!-- /numbers:tau -->: <!-- numbers:gated-voice-web -->80.9<!-- /numbers:gated-voice-web --> steps against the plain tree's <!-- numbers:voice-web -->79.0<!-- /numbers:voice-web -->, and nearly flat across thresholds (<!-- numbers:gate-sweep-voice-web -->80.4–81.2<!-- /numbers:gate-sweep-voice-web -->). At best parity.

## Decision: typing the goal is out

Typing a goal with a switch costs more than it saves. Voice on the phone became the way to give a goal: **speak for intent, press for control.** The phone link got a goal message, the phone page a "Say what you want" button, and the in-page Goal menu puts "Say it on your phone" first whenever a phone is paired. Typing remains a fallback ("Type it", or a helper typing in the popup); for someone who cannot speak, the numbers say no goal is the faster choice.

## Decision: our own deck is demoted

The deck was the idea we started with, and the numbers never backed it. The default menu is now the scan tree, with cards only for actions that type or choose a value (or a short sequence the model proposes), and only when their probability clears <!-- numbers:tau -->0.50<!-- /numbers:tau -->. Plain clicks get no card, since the tree already puts the likeliest element first. The 3-card deck stays as an option for comparison sessions.

## I8. Live websites

- **Tested.** The shipped extension on live public sites through the production ranking API, driven by an oracle presser that presses at the right moment through the same message the phone uses.
- **Saw.** Several candidate sites refused automated browsers (Tripadvisor and TheFork behind bot protection, IMDb with 403, Allrecipes with 402), so we chose <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> open ones. Then each site found something:
  - TMDB marks its search suggestions `aria-hidden` while showing them. → Open combobox lists are read anyway.
  - TMDB ships a hidden login dialog with a password field on every page, which switched the model off site-wide. → Only a password field on show, or in a login form on show, keeps a page local. Pages with a visible password field are still never sent.
  - BBC Food's Vegetarian checkbox is invisible (opacity 0) behind a styled label. → Styled checkboxes and radios are reached through their label.
  - The scanned area was computed with a stale panel height, so after typing, the search button next to the field fell out of the scan: in one run it took 21 presses of Next page to get back to it. → The scanned area no longer depends on which menu is on show.
  - Row-column runs were asking the ranking API for nothing. → Row-column mode never does.
  - The site's own name turned up as a value card ("Type 'Wikipedia'"). → Filtered.
  - Links were named by their tooltip rather than their text. → Named by what they show.
  - An unreadable model answer paused the model for a minute. → Ask again after 2 s.
- **Result.** Over <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> tasks: <!-- numbers:live-rc-steps -->403<!-- /numbers:live-rc-steps --> steps with row-column scanning, <!-- numbers:live-hn-steps -->153<!-- /numbers:live-hn-steps --> with Halfnod (<!-- numbers:live-x -->2.63×<!-- /numbers:live-x --> fewer). Details: [`field/live-bench.md`](field/live-bench.md).

A privacy review after these runs found the page's host going out with each ranking request; it no longer does.

## Next

Sessions with people, starting with switch users on their own setups and tasks, with the protocol in [field/PROTOCOL.md](field/PROTOCOL.md): <!-- numbers:field-sessions-status -->not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)<!-- /numbers:field-sessions-status -->.
