# Judging criteria and where to find the evidence

Each criterion, the short answer, and the exact file, link or command behind it. Numbers come from the result files through [`scripts/render-docs.ts`](scripts/render-docs.ts) (`pnpm run docs:check` verifies them). Evidence tiers are defined in [CLAIMS.md](CLAIMS.md).

## 1. Execution: does the demo show a working core feature?

The core feature: a single press does what used to take many, on any website, with an old phone as the switch.

| Evidence | Where | Tier |
| :-- | :-- | :-- |
| Phone switch link, live, no install: pair a phone, press, see the lag and how presses are placed in time | <https://halfnod.vercel.app/switch/latency> | VERIFIED-LIVE |
| Phone switch page | <https://halfnod.vercel.app/switch> | VERIFIED-LIVE |
| Ranking API, live, with input checks, rate limit and daily cap | `POST https://halfnod.vercel.app/api/rank` ([JUDGES.md](JUDGES.md) has a `curl`) | VERIFIED-LIVE |
| The extension, installable | [latest release zip](https://github.com/RaYYeR220/halfnod/releases/latest), steps in [README → Quick start](README.md#quick-start) | VERIFIED-LIVE |
| Playground on Mind2Web tasks, no install: be the switch, then compare with row-column | <https://halfnod.vercel.app/play> | VERIFIED-LIVE |
| One press on the top prediction does the action; row-column needs rows first | `pnpm -F extension e2e -g "one press on the top prediction"` ([`scan.spec.ts`](apps/extension/e2e/scan.spec.ts)) | REPRODUCIBLE |
| A confident value card types the value from the goal in one press | `pnpm -F extension e2e -g "confident value card"` | REPRODUCIBLE |
| A goal said on the phone sets the goal; one phone press then takes the value card | `pnpm -F extension e2e -g "goal said on the phone"` ([`phone.spec.ts`](apps/extension/e2e/phone.spec.ts)) | REPRODUCIBLE |
| A phone press that arrives 300 ms late selects what was lit when it was pressed | `pnpm -F extension e2e -g "300 ms late"` | REPRODUCIBLE |
| A dropped phone pauses scanning, the keyboard still works, the phone comes back without pairing again | `pnpm -F extension e2e -g "dropped phone"` | REPRODUCIBLE |
| The shipped extension on <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> live websites: <!-- numbers:live-rc-steps -->403<!-- /numbers:live-rc-steps --> steps row-column against <!-- numbers:live-hn-steps -->153<!-- /numbers:live-hn-steps --> Halfnod, <!-- numbers:live-completion -->6 of 6 tasks completed in both modes<!-- /numbers:live-completion --> | [`field/live-bench.md`](field/live-bench.md), `pnpm -F extension bench:live` | MEASURED-ONCE |
| All tests | `pnpm -r test` (unit tests, four packages), `pnpm -F extension e2e` (end to end in Chromium), `python -m pytest bench/py` (data pipeline) | REPRODUCIBLE |

## 2. Originality: what makes the approach distinctive?

| What | Why it is different | Where |
| :-- | :-- | :-- |
| Prediction reshapes the scan itself | Not a suggestion bar on top of ordinary scanning: the predicted probabilities build the scan tree with the fewest expected steps, so likely targets come first and everything else stays reachable. | [`packages/engine/src/scan/tree.ts`](packages/engine/src/scan/tree.ts) |
| Speak for intent, press for control | The goal is said once on the phone; every action is still a press the person chooses. This came out of the data: typing the goal costs <!-- numbers:typed-entry-web -->265.3<!-- /numbers:typed-entry-web --> steps, saying it <!-- numbers:voice-entry-steps -->2<!-- /numbers:voice-entry-steps -->. | [ITERATIONS.md → I7](ITERATIONS.md#i7-benchmark-iteration-2), [`apps/web/src/app/switch/voice.ts`](apps/web/src/app/switch/voice.ts) |
| An old phone as a wireless switch and microphone | No switch interface to buy. WebRTC peer-to-peer, presses timestamped on the phone and placed on the computer's clock by a running clock sync, so network delay does not shift what gets selected. | [`apps/web/src/lib/rtc.ts`](apps/web/src/lib/rtc.ts), [`packages/engine/src/scanner/scanner.ts`](packages/engine/src/scanner/scanner.ts) |
| Value cards | One press types or chooses a whole value ("Type "krakow" into Search Wikipedia"), shown only when the model is confident. | [`apps/extension/src/content/menus.ts`](apps/extension/src/content/menus.ts) |
| A benchmark of whole tasks for one switch | Mind2Web replayed as single-switch scanning: whole tasks including typing and goal entry, unreachable steps charged equally, a press-error model, typed against spoken goals, a published baseline (MindAct). | [`bench/`](bench/), [`bench/results/summary.md`](bench/results/summary.md) |

## 3. Value to users: how well does it serve the people it was built for?

| Evidence | Number | Tier |
| :-- | :-- | :-- |
| Time per Mind2Web task, spoken goal against row-column, at 1 s per step | <!-- numbers:voice-min-web -->1.3<!-- /numbers:voice-min-web --> against <!-- numbers:rc-min-web -->3.1<!-- /numbers:rc-min-web --> minutes (<!-- numbers:voice-x-web -->2.36×<!-- /numbers:voice-x-web --> fewer steps) | REPRODUCIBLE (seconds MODELED) |
| Presses per task (each press is effort) | <!-- numbers:voice-presses-web -->22.4<!-- /numbers:voice-presses-web --> against <!-- numbers:rc-presses-web -->34.9<!-- /numbers:rc-presses-web --> | REPRODUCIBLE |
| Per action | <!-- numbers:per-action-claim -->a click 19.1 → 4.1, typing a value 77.9 → 27.0, choosing from a list 18.1 → 6.0 steps (row-column → Halfnod)<!-- /numbers:per-action-claim --> | REPRODUCIBLE |
| With mistimed presses (probability <!-- numbers:noise-e -->0.15<!-- /numbers:noise-e -->) | <!-- numbers:voice-noisy-web -->122.3<!-- /numbers:voice-noisy-web --> against <!-- numbers:rc-noisy-web -->320.1<!-- /numbers:rc-noisy-web --> steps per task | MODELED |
| Live websites, oracle presser | <!-- numbers:live-hn-s -->187<!-- /numbers:live-hn-s --> s against <!-- numbers:live-rc-s -->439<!-- /numbers:live-rc-s --> s over <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> tasks | MEASURED-ONCE |
| Sessions with people (phone as the only switch) | <!-- numbers:field-sessions-status -->not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)<!-- /numbers:field-sessions-status --> | MEASURED-ONCE |

What serves users beyond speed:

- **Privacy by default.** Pages with a password field and excluded sites send nothing; typed private values are sent as `[private]`; the server keeps nothing from the page. [README → Privacy](README.md#privacy), `pnpm -F extension e2e -g "password field"`.
- **Nothing extra to buy.** Any phone with a browser is the switch; a key or USB switch works too, and two-switch scanning is an option.
- **Fits the person.** A timing check suggests the scan speed from the person's own presses; long-press goes back; scanning pauses after a set number of rounds without a press. [`apps/extension/src/shared/settings.ts`](apps/extension/src/shared/settings.ts).
- **Honest about the gap.** Not yet tested with switch users; the first field session is one person, the builder. [README → Honest limits](README.md#honest-limits).

## 4. Demo and iteration: does the team show how testing shaped the build?

| Evidence | Where |
| :-- | :-- |
| Eight measured iterations, each "tested → saw → changed", with numbers from the result files | [ITERATIONS.md](ITERATIONS.md) |
| Two of our own features removed because of the numbers: the 3-card deck (lost to the tree by <!-- numbers:v1-deck-gap -->1.2–11.9<!-- /numbers:v1-deck-gap --> steps per task) and typing the goal (<!-- numbers:typed-x-web -->0.54×<!-- /numbers:typed-x-web --> of row-column's speed) | [ITERATIONS.md → Decisions](ITERATIONS.md#decision-typing-the-goal-is-out), [README → What we threw away](README.md#what-we-threw-away-because-of-the-numbers) |
| A leak in our own pipeline found and fixed (a perfect tell on <!-- numbers:leak-pct-web -->21.7%<!-- /numbers:leak-pct-web --> of `test_website` steps) | [ITERATIONS.md → I2](ITERATIONS.md#i2-a-leak-in-our-own-extraction) |
| Iteration 1 and 2 side by side, including "change against iteration 1" tables | [`bench/results/summary.md`](bench/results/summary.md) |
| Fixes found on live sites, one commit each | [ITERATIONS.md → I8](ITERATIONS.md#i8-live-websites), `git log --oneline -- apps/extension` |
| Every claim with its evidence tier, and what we do not claim | [CLAIMS.md](CLAIMS.md) |
| What is real and what is simulated | [MOCKS.md](MOCKS.md) |
| Numbers that cannot drift from the data | `pnpm run docs:check` |
