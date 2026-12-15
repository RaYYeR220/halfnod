# Claims and evidence

Every public claim we make about Halfnod, with the kind of evidence behind it. Numbers sit between `<!-- numbers:… -->` markers and are written by [`scripts/render-docs.ts`](scripts/render-docs.ts) from the result files; [the last section](#where-each-number-comes-from) lists the file and JSON path of each one, and `pnpm run docs:check` fails if any of them drifts.

| Tier | Meaning |
| :-- | :-- |
| **REPRODUCIBLE** | A script in this repo writes a result file; rerun the script and you get the file. Model answers are cached, so a rerun from the cache is exact; from an empty cache the hosted model may answer slightly differently. |
| **VERIFIED-LIVE** | A URL anyone can open now. |
| **MEASURED-ONCE** | Measured once on live websites or with a person; pages and people change, so a rerun gives close but not identical numbers. |
| **MODELED** | Follows from an assumption we chose (dictation cost, press errors, seconds per step). The assumption is stated. |
| **NOT-CLAIMED** | Things we explicitly do not claim. |

## REPRODUCIBLE

Benchmark numbers are from Multimodal-Mind2Web `test_website` (<!-- numbers:web-tasks -->142<!-- /numbers:web-tasks --> tasks, <!-- numbers:web-steps -->1019<!-- /numbers:web-steps --> steps) unless the row says `test_task` (<!-- numbers:task-tasks -->177<!-- /numbers:task-tasks --> tasks, <!-- numbers:task-steps -->1339<!-- /numbers:task-steps --> steps). A step is one scan interval; every step of a task is counted.

| # | Claim | Evidence | Rerun |
| :-- | :-- | :-- | :-- |
| R1 | With the goal spoken, Halfnod needs <!-- numbers:voice-web -->79.0<!-- /numbers:voice-web --> scan steps per task against <!-- numbers:rc-web -->186.3<!-- /numbers:rc-web --> for row-column scanning: <!-- numbers:voice-x-web -->2.36×<!-- /numbers:voice-x-web --> fewer. On `test_task`: <!-- numbers:voice-task -->78.5<!-- /numbers:voice-task --> against <!-- numbers:rc-task -->183.0<!-- /numbers:rc-task --> (<!-- numbers:voice-x-task -->2.33×<!-- /numbers:voice-x-task -->). | [`bench/results/v2/test_website.json`](bench/results/v2/test_website.json), [`test_task.json`](bench/results/v2/test_task.json), [`summary.md`](bench/results/summary.md) | `pnpm -F bench run run --split test_task`, then `--split test_website`, then `pnpm -F bench report` |
| R2 | Without a goal, Halfnod needs <!-- numbers:nogoal-web -->124.4<!-- /numbers:nogoal-web --> steps (<!-- numbers:nogoal-x-web -->1.50×<!-- /numbers:nogoal-x-web -->), about the same as a scan tree on page cues alone (<!-- numbers:prior-web -->127.1<!-- /numbers:prior-web -->, <!-- numbers:prior-x-web -->1.47×<!-- /numbers:prior-x-web -->). | same | same |
| R3 | With the whole task sentence handed over (an upper bound), <!-- numbers:full-web -->68.5<!-- /numbers:full-web --> steps (<!-- numbers:full-x-web -->2.72×<!-- /numbers:full-x-web -->). | same | same |
| R4 | Typing a short goal with the switch costs <!-- numbers:typed-entry-web -->265.3<!-- /numbers:typed-entry-web --> steps and makes the whole task slower than row-column: <!-- numbers:typed-web -->342.3<!-- /numbers:typed-web --> steps (<!-- numbers:typed-x-web -->0.54×<!-- /numbers:typed-x-web -->). | same, `saygoal.typedSteps` | same |
| R5 | Per action with a spoken goal (reachable steps): <!-- numbers:per-action-claim -->a click 19.1 → 4.1, typing a value 77.9 → 27.0, choosing from a list 18.1 → 6.0 steps (row-column → Halfnod)<!-- /numbers:per-action-claim -->. | same, `methods.*.perOp` | same |
| R6 | Steps whose recorded target no scanner could offer (<!-- numbers:unreach-pct-web -->25.1%<!-- /numbers:unreach-pct-web --> of `test_website` steps, <!-- numbers:unreach-pct-task -->16.3%<!-- /numbers:unreach-pct-task --> of `test_task`) are charged the same for every method and are included in every number above. | same, `counts.unreachable` | same |
| R7 | Our 3-card deck lost to the plain scan tree in every goal regime in iteration 1, by <!-- numbers:v1-deck-gap -->1.2–11.9<!-- /numbers:v1-deck-gap --> steps per task; a confidence gate at <!-- numbers:tau -->0.50<!-- /numbers:tau --> only reaches parity (<!-- numbers:gated-voice-web -->80.9<!-- /numbers:gated-voice-web --> against <!-- numbers:voice-web -->79.0<!-- /numbers:voice-web -->). | [`bench/results/test_website.json`](bench/results/test_website.json), [`test_task.json`](bench/results/test_task.json) (iteration 1), v2 files | Iteration 1 was run at commit <!-- numbers:v1-code -->`e2bcf62`<!-- /numbers:v1-code -->; the iteration 2 run (R1) recomputes all iteration 1 methods and matches them exactly ([summary.md](bench/results/summary.md)) |
| R8 | Goals suggested by the model make things worse than no goal: <!-- numbers:v1-pick-web -->131.0<!-- /numbers:v1-pick-web --> against <!-- numbers:v1-nogoal-web -->124.4<!-- /numbers:v1-nogoal-web --> steps per task. | iteration 1 files, `pickgoal` | as R7 |
| R9 | The local ranker, fitted on <!-- numbers:rk-train-steps -->1802<!-- /numbers:rk-train-steps --> train steps, puts the right element first in <!-- numbers:rk-goal-r1-fit -->0.209<!-- /numbers:rk-goal-r1-fit --> of `test_task` steps with a goal (hand-set weights: <!-- numbers:rk-goal-r1-default -->0.200<!-- /numbers:rk-goal-r1-default -->) and <!-- numbers:rk-nogoal-r1-fit -->0.118<!-- /numbers:rk-nogoal-r1-fit --> without one (<!-- numbers:rk-nogoal-r1-default -->0.059<!-- /numbers:rk-nogoal-r1-default -->). | [`bench/results/ranker.json`](bench/results/ranker.json) | `pnpm -F bench featurize --split train_sub`, `--split test_task`, `python bench/py/fit_ranker.py --train train_sub --eval test_task` |
| R10 | `openai-gpt-6-luna` was chosen in a <!-- numbers:pilot-steps -->40<!-- /numbers:pilot-steps -->-step pilot of <!-- numbers:pilot-models -->5<!-- /numbers:pilot-models --> models: lowest mean scan-tree steps (<!-- numbers:pilot-luna-steps -->3.225<!-- /numbers:pilot-luna-steps -->, against <!-- numbers:pilot-feature-steps -->4.325<!-- /numbers:pilot-feature-steps --> for the feature ranker alone) among models with a median answer within <!-- numbers:pilot-max-s -->2.5<!-- /numbers:pilot-max-s --> s. | [`bench/results/pilot.json`](bench/results/pilot.json) | the pilot command in [README → Reproduce](README.md#reproduce) |
| R11 | The one tuned setting, the value card threshold <!-- numbers:tau -->0.50<!-- /numbers:tau -->, was chosen on `test_task` and frozen for `test_website`. | v2 files, `config.tau`, `config.tauSource` | as R1 |
| R12 | A page with a password field is never sent to the ranking API. | [`apps/extension/e2e/scan.spec.ts`](apps/extension/e2e/scan.spec.ts) | `pnpm -F extension e2e -g "password field"` |
| R13 | Row-column mode never calls the ranking API. | same file | `pnpm -F extension e2e -g "row-column mode never asks"` |
| R14 | A phone press that reaches the computer 300 ms late still selects what was lit when it was pressed. | [`apps/extension/e2e/phone.spec.ts`](apps/extension/e2e/phone.spec.ts) | `pnpm -F extension e2e -g "300 ms late"` |
| R15 | The ranking API keeps only the allowed fields of a request and never logs page content, the goal or the host. | [`apps/web/test/rank.test.ts`](apps/web/test/rank.test.ts) | `pnpm -F web test` |
| R16 | Every number in these docs and on the website matches the result files. | [`scripts/render-docs.ts`](scripts/render-docs.ts), [`scripts/site-data.ts`](scripts/site-data.ts) | `pnpm run docs:check` |

## VERIFIED-LIVE

| # | Claim | URL |
| :-- | :-- | :-- |
| V1 | The phone switch page is live: pairing by QR code, one big Press button, "Say what you want". It needs a pairing code from the extension or the latency page. | <https://halfnod.vercel.app/switch> |
| V2 | The phone latency check is live and needs no install: pair a phone, press when the box lights up, read the lag, round trip and reaction time. | <https://halfnod.vercel.app/switch/latency> |
| V3 | The ranking API is live. It refuses browser origins other than Chrome extensions and the site itself, checks every field, and answers 400 to a malformed body without calling the model. | `POST https://halfnod.vercel.app/api/rank` (example in [JUDGES.md](JUDGES.md)) |
| V4 | The extension build is downloadable. | <https://github.com/RaYYeR220/halfnod/releases/latest> |
| V5 | The playground is live and needs no install: real Mind2Web tasks on their real pages, with you as the switch, in Halfnod or row-column mode. | <https://halfnod.vercel.app/play> |

## MEASURED-ONCE

| # | Claim | Evidence | Rerun |
| :-- | :-- | :-- | :-- |
| M1 | On <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> live websites with an oracle presser, the shipped extension took <!-- numbers:live-hn-steps -->153<!-- /numbers:live-hn-steps --> steps against <!-- numbers:live-rc-steps -->403<!-- /numbers:live-rc-steps --> for row-column scanning (<!-- numbers:live-x -->2.63×<!-- /numbers:live-x --> fewer), <!-- numbers:live-hn-presses -->82<!-- /numbers:live-hn-presses --> presses against <!-- numbers:live-rc-presses -->152<!-- /numbers:live-rc-presses -->, <!-- numbers:live-hn-s -->187<!-- /numbers:live-hn-s --> s against <!-- numbers:live-rc-s -->439<!-- /numbers:live-rc-s --> s. One run per mode. | [`field/live-bench.json`](field/live-bench.json), [`live-bench.md`](field/live-bench.md) | `pnpm -F extension bench:live` |
| M2 | On those runs the production ranking API answered with per-task medians of <!-- numbers:live-model-s -->1.0–2.2<!-- /numbers:live-model-s --> s. | same, `runs.halfnod.ai` | same |
| M3 | In the benchmark, model calls had per-run medians of <!-- numbers:bench-median-s-v2 -->1.2–1.3<!-- /numbers:bench-median-s-v2 --> s per call. | v2 files, `llm.*.medianMs` | as R1 (from an empty cache) |
| M4 | Sessions with people: <!-- numbers:field-sessions-status -->not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)<!-- /numbers:field-sessions-status -->. | `field/sessions/`, [`field/PROTOCOL.md`](field/PROTOCOL.md) | the protocol |
| M5 | Phone switch latency on a real phone: <!-- numbers:phone-latency-status -->not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)<!-- /numbers:phone-latency-status -->. | `field/sessions/` (latency file from [/switch/latency](https://halfnod.vercel.app/switch/latency)) | the protocol, step 5 |

## MODELED

| # | Assumption | Where it matters |
| :-- | :-- | :-- |
| D1 | Saying the goal costs <!-- numbers:voice-entry-steps -->2<!-- /numbers:voice-entry-steps --> steps (start and stop dictation) and the transcript is correct. | Every "spoken goal" number (R1, R5, R7). |
| D2 | What a person says is the task text lowercased, without punctuation and stopwords (<!-- numbers:short-goal-words-web -->10.2<!-- /numbers:short-goal-words-web --> words on average). Real phrasing will differ. | Same. |
| D3 | The simulated presser never misses. The error model: each press is mistimed with probability <!-- numbers:noise-e-low -->0.05<!-- /numbers:noise-e-low --> or <!-- numbers:noise-e -->0.15<!-- /numbers:noise-e -->, and each mistake costs an undo of <!-- numbers:noise-undo -->2<!-- /numbers:noise-undo --> steps plus a retry. The 0.15 is close to the timing-error rates measured for six people with cerebral palsy ([Simpson, Koester & LoPresti (2006)](https://kpronline.com/files/Evaluation-of-an-adaptive-row-column-scanning-system.pdf), Table 7: 15.3% and 14.0%). At <!-- numbers:noise-e -->0.15<!-- /numbers:noise-e -->: <!-- numbers:rc-noisy-web -->320.1<!-- /numbers:rc-noisy-web --> steps per task for row-column, <!-- numbers:voice-noisy-web -->122.3<!-- /numbers:voice-noisy-web --> for Halfnod with a spoken goal. | Noisy-press table in the README. |
| D4 | Seconds are steps times the scan interval (1 s in the headline; the summary has <!-- numbers:intervals -->0.52 s, 1 s, 1.5 s<!-- /numbers:intervals -->). Waiting for page loads and model answers is not counted. | "Minutes" in the README. |
| D5 | Typing uses a row-column scanning keyboard; Halfnod's keyboard adds a <!-- numbers:completion-k -->3<!-- /numbers:completion-k -->-word completion row from <!-- numbers:vocab-words -->2838<!-- /numbers:vocab-words --> words of <!-- numbers:vocab-tasks -->1009<!-- /numbers:vocab-tasks --> train task texts (no test text). | R4. |
| D6 | A suggested goal is taken by a simulated user who picks the suggestion closest to the task (word overlap) and pays its position in steps. | R8. |
| D7 | The position of an option in a list is estimated from the list's text. | Choosing from lists. |

## NOT-CLAIMED

- **Not tested with switch users or people with disabilities.** The only person to have used it so far is the builder, who is not a switch user.
- **No accuracy claim for speech recognition**, least of all for dysarthric speech. The benchmark assumes a correct transcript.
- **Not a medical device.** No clinical claim, and not a replacement for an assessment by an AAC or occupational therapy professional.
- **No phone latency number** until it is measured on a real phone. The late-press correction is tested with a simulated delay only.
- **No task success rate for real users.** The live-site runs use an oracle presser that knows the path.
- **No separate benchmark number for the shipped default menu** (the tree with value cards only when confident). It sits between two benchmarked rows; see the README.
- **No claim beyond desktop Chrome**, and none for networks that block direct connections: there is no TURN relay.
- **No claim on Mind2Web `test_domain`.** We ran `test_task` and `test_website` only.
- **No claim that the hosted model's answers stay the same** over time or across providers.
- **No accessibility conformance claim (WCAG)** for the extension's own panel and pages or for the website; they have not been audited. Automated checks (axe) run on every page of the website in `pnpm -F web e2e`; they catch only part of what an audit would.
- **No claim that the live-site numbers carry over** to other sites or to repeated runs: <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> tasks, one run per mode, on pages that change.
- **No claim about behaviour under real traffic.** The hosted API has not been load-tested. Its rate limit, daily spend cap and pairing mailbox are shared by all server instances through Redis ([MOCKS.md](MOCKS.md)).

## Where each number comes from

Every inline number used in the docs, its current value and the file and JSON path it is read from. Tables carry their own source line.

<!-- numbers:sources -->
| Block | Value | Read from |
| :-- | :-- | :-- |
| `ablation-voice-web` | 79.2 | `bench/results/v2/test_website.json` → `gate.sweep.saygoal_voice["tau:0.50"].mean` |
| `bench-calls-v2` | 7975 | sum of `llm.*.calls` in `bench/results/v2/test_website.json` → `llm` and `bench/results/v2/test_task.json` → `llm` |
| `bench-list-usd-v2` | $1.32 | `bench/results/v2/test_website.json` → `usd.total` + `bench/results/v2/test_task.json` → `usd.total` |
| `bench-median-s-v2` | 1.2–1.3 | `llm.{nogoal,pickgoal,saygoal,fullgoal}.medianMs` in both iteration 2 files |
| `completion-k` | 3 | `bench/results/v2/test_website.json` → `config.shortGoal.completionK` |
| `deck-k` | 3 | `bench/results/v2/test_website.json` → `config.deckK` |
| `field-sessions-status` | not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites) | no session files in `field/sessions/` |
| `full-web` | 68.5 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_fullgoal.perTask.all.mean` |
| `full-x-web` | 2.72× | `bench/results/v2/test_website.json` → `methods.halfnod_tree_fullgoal.vsRowcol.all.ratioOfMeans` |
| `gate-sweep-voice-web` | 80.4–81.2 | `bench/results/v2/test_website.json` → `gate.sweep.saygoal_voice["always:*"].mean` over τ 0.20–0.60 |
| `gated-voice-web` | 80.9 | `bench/results/v2/test_website.json` → `methods.halfnod_gated_saygoal_voice.perTask.all.mean` |
| `hero-nogoal` | 87 | `bench/results/v2/playground_tasks.json` → row "Reserve a table at highly rated restaurant in Paris for 2.", column `halfnod_tree_nogoal` |
| `hero-rc` | 121 | `bench/results/v2/playground_tasks.json` → row "Reserve a table at highly rated restaurant in Paris for 2.", column `rowcol` |
| `hero-task` | “Reserve a table at highly rated restaurant in Paris for 2.” (tripadvisor) | `bench/results/v2/playground_tasks.json` → row "Reserve a table at highly rated restaurant in Paris for 2." |
| `hero-voice` | 32 | `bench/results/v2/playground_tasks.json` → row "Reserve a table at highly rated restaurant in Paris for 2.", column `halfnod_tree_saygoal_voice` |
| `intervals` | 0.52 s, 1 s, 1.5 s | `bench/results/v2/test_website.json` → `config.intervalsS` |
| `la-goal` | “Find restaurants in Los Angeles” | `bench/results/test_website.json` → `tasks[taskId].pick.goal` for that task |
| `la-task` | “Find Italian restaurants in New York City near Central Park.” | `bench/results/v2/playground_tasks.json` → row "Find Italian restaurants in New York City near Central Park." |
| `leak-pct-task` | 10.7% | `bench/results/v2/test_task.json` → `counts.unreachable.byReason.outside_filter` ÷ (`counts.steps` − `counts.unreachable.byReason.empty_target`) |
| `leak-pct-web` | 21.7% | `bench/results/v2/test_website.json` → `counts.unreachable.byReason.outside_filter` ÷ (`counts.steps` − `counts.unreachable.byReason.empty_target`) |
| `live-completion` | 6 of 6 tasks completed in both modes | `tasks[].runs.{rowcol,halfnod}.completed` in `field/live-bench.json` |
| `live-hn-presses` | 82 | sum of `tasks[].runs.halfnod.presses` in `field/live-bench.json` (tasks done in both modes) |
| `live-hn-s` | 187 | sum of `tasks[].runs.halfnod.seconds` in `field/live-bench.json` (tasks done in both modes) |
| `live-hn-steps` | 153 | sum of `tasks[].runs.halfnod.steps` in `field/live-bench.json` (tasks done in both modes) |
| `live-model-s` | 1.0–2.2 | `tasks[].runs.halfnod.ai.medianMs` in `field/live-bench.json` |
| `live-rc-presses` | 152 | sum of `tasks[].runs.rowcol.presses` in `field/live-bench.json` (tasks done in both modes) |
| `live-rc-s` | 439 | sum of `tasks[].runs.rowcol.seconds` in `field/live-bench.json` (tasks done in both modes) |
| `live-rc-steps` | 403 | sum of `tasks[].runs.rowcol.steps` in `field/live-bench.json` (tasks done in both modes) |
| `live-tasks` | 6 | tasks with both runs completed in `field/live-bench.json` |
| `live-wiki-type-s` | 45.3 | `field/live-bench.json` → `tasks[id=wikipedia].runs.rowcol.actions[via=keyboard].seconds` |
| `live-wiki-type-steps` | 43 | `field/live-bench.json` → `tasks[id=wikipedia].runs.rowcol.actions[via=keyboard].steps` |
| `live-x` | 2.63× | sum of `tasks[].runs.rowcol.steps` in `field/live-bench.json` (tasks done in both modes) ÷ the same for `halfnod` |
| `llm-top-k` | 60 | `bench/results/v2/test_website.json` → `config.llmTopK` |
| `model` | `openai-gpt-6-luna` | `bench/results/v2/test_website.json` → `model` |
| `nogoal-web` | 124.4 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_nogoal.perTask.all.mean` |
| `nogoal-x-web` | 1.50× | `bench/results/v2/test_website.json` → `methods.halfnod_tree_nogoal.vsRowcol.all.ratioOfMeans` |
| `noise-e` | 0.15 | `bench/results/v2/test_website.json` → `config.noise.default.e` |
| `noise-e-low` | 0.05 | `bench/results/v2/test_website.json` → `config.noise.low.e` |
| `noise-undo` | 2 | `bench/results/v2/test_website.json` → `config.noise.default.undo` |
| `paid-v2` | $0.38 | `bench/results/v2/test_website.json` → `spend.iterationUsd` |
| `per-action-claim` | a click 19.1 → 4.1, typing a value 77.9 → 27.0, choosing from a list 18.1 → 6.0 steps (row-column → Halfnod) | `bench/results/v2/test_website.json` → `methods.{rowcol,halfnod_tree_saygoal_voice}.perOp.<op>.reachable.mean` |
| `phone-latency-status` | not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites) | no phone latency files in `field/sessions/` |
| `pilot-feature-steps` | 4.325 | `bench/results/pilot.json` → `feature.mean_tree_steps` |
| `pilot-gemini-cost-x` | 5.1× | `bench/results/pilot.json` → `models["gemini-3-5-flash-lite"].usd` ÷ `models["openai-gpt-6-luna"].usd` |
| `pilot-gemini-steps` | 3.225 | `bench/results/pilot.json` → `models["gemini-3-5-flash-lite"].mean_tree_steps` |
| `pilot-luna-steps` | 3.225 | `bench/results/pilot.json` → `models["openai-gpt-6-luna"].mean_tree_steps` |
| `pilot-max-s` | 2.5 | `bench/results/pilot.json` → `rule` (median_ms limit) |
| `pilot-mistral-s` | 3.4 | `bench/results/pilot.json` → `models["mistral-small-3-2-24b-instruct"].median_ms` |
| `pilot-models` | 5 | number of keys in `bench/results/pilot.json` → `models` |
| `pilot-qwen-malformed` | 2 | `bench/results/pilot.json` → `models["qwen-4-35b-a3b"].statuses.malformed` |
| `pilot-rule` | “recommended = lowest mean_tree_steps among models with median_ms <= 2500” | `bench/results/pilot.json` → `rule` |
| `pilot-steps` | 40 | `bench/results/pilot.json` → `steps` |
| `prior-web` | 127.1 | `bench/results/v2/test_website.json` → `methods.tree_prior.perTask.all.mean` |
| `prior-x-web` | 1.47× | `bench/results/v2/test_website.json` → `methods.tree_prior.vsRowcol.all.ratioOfMeans` |
| `rc-min-web` | 3.1 | `bench/results/v2/test_website.json` → `methods.rowcol.secondsPerTask["1.00"].mean` ÷ 60 |
| `rc-noisy-web` | 320.1 | `bench/results/v2/test_website.json` → `methods.rowcol.noisyPerTask.e015.mean` |
| `rc-presses-web` | 34.9 | `bench/results/v2/test_website.json` → `methods.rowcol.pressesPerTask.mean` |
| `rc-reach-web` | 151.2 | `bench/results/v2/test_website.json` → `methods.rowcol.perTask.reachable.mean` |
| `rc-task` | 183.0 | `bench/results/v2/test_task.json` → `methods.rowcol.perTask.all.mean` |
| `rc-web` | 186.3 | `bench/results/v2/test_website.json` → `methods.rowcol.perTask.all.mean` |
| `rk-eval-steps` | 1122 | `bench/results/ranker.json` → `modes.goal.fitted.steps_scored` |
| `rk-goal-r1-default` | 0.200 | `bench/results/ranker.json` → `modes.goal.default["R@1"]` |
| `rk-goal-r1-fit` | 0.209 | `bench/results/ranker.json` → `modes.goal.fitted["R@1"]` |
| `rk-goal-r10-default` | 0.587 | `bench/results/ranker.json` → `modes.goal.default["R@10"]` |
| `rk-goal-r10-fit` | 0.671 | `bench/results/ranker.json` → `modes.goal.fitted["R@10"]` |
| `rk-nogoal-r1-default` | 0.059 | `bench/results/ranker.json` → `modes.nogoal.default["R@1"]` |
| `rk-nogoal-r1-fit` | 0.118 | `bench/results/ranker.json` → `modes.nogoal.fitted["R@1"]` |
| `rk-train-steps` | 1802 | `bench/results/ranker.json` → `modes.goal.train_steps` |
| `short-goal-words-web` | 10.2 | `bench/results/v2/test_website.json` → `saygoal.words.mean` |
| `task-steps` | 1339 | `bench/results/v2/test_task.json` → `counts.steps` |
| `task-tasks` | 177 | `bench/results/v2/test_task.json` → `counts.tasks` |
| `tau` | 0.50 | `bench/results/v2/test_website.json` → `config.tau.always` |
| `typed-entry-web` | 265.3 | `bench/results/v2/test_website.json` → `saygoal.typedSteps.mean` |
| `typed-web` | 342.3 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_typed.perTask.all.mean` |
| `typed-x-web` | 0.54× | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_typed.vsRowcol.all.ratioOfMeans` |
| `unreach-charge-web` | 35.1 | `bench/results/v2/test_website.json` → `methods.rowcol.breakdown.unreachable` |
| `unreach-pct-task` | 16.3% | `bench/results/v2/test_task.json` → `counts.unreachable.total` ÷ `counts.steps` |
| `unreach-pct-web` | 25.1% | `bench/results/v2/test_website.json` → `counts.unreachable.total` ÷ `counts.steps` |
| `unreach-task` | 218 | `bench/results/v2/test_task.json` → `counts.unreachable.total` |
| `unreach-web` | 256 | `bench/results/v2/test_website.json` → `counts.unreachable.total` |
| `v1-click-full-web` | 4.0 | `bench/results/test_website.json` → `methods.halfnod_tree_fullgoal.perOp.CLICK.reachable.mean` |
| `v1-click-rc-web` | 19.1 | `bench/results/test_website.json` → `methods.rowcol.perOp.CLICK.reachable.mean` |
| `v1-click-x-web` | 4.8× | `bench/results/test_website.json` → `methods.rowcol.perOp.CLICK.reachable.mean` ÷ `methods.halfnod_tree_fullgoal.perOp.CLICK.reachable.mean` |
| `v1-code` | `e2bcf62` | `bench/results/test_website.json` → `code` |
| `v1-deck-gap` | 1.2–11.9 | `methods.halfnod_deck_*` − `methods.halfnod_tree_*` (`perTask.all.mean`), three goal regimes, `bench/results/test_website.json` → `methods` and `bench/results/test_task.json` → `methods` |
| `v1-full-x-web` | 2.72× | `bench/results/test_website.json` → `methods.halfnod_tree_fullgoal.vsRowcol.all.ratioOfMeans` |
| `v1-macro-pct-web` | 3.5% | `bench/results/test_website.json` → `methods.halfnod_deck_fullgoal.deck.covered` |
| `v1-methods` | 10 | number of keys in `bench/results/test_website.json` → `methods` |
| `v1-nogoal-web` | 124.4 | `bench/results/test_website.json` → `methods.halfnod_tree_nogoal.perTask.all.mean` |
| `v1-nogoal-x-web` | 1.50× | `bench/results/test_website.json` → `methods.halfnod_tree_nogoal.vsRowcol.all.ratioOfMeans` |
| `v1-pick-jaccard-web` | 0.09 | `bench/results/test_website.json` → `pickgoal.meanJaccard` |
| `v1-pick-web` | 131.0 | `bench/results/test_website.json` → `methods.halfnod_tree_pickgoal.perTask.all.mean` |
| `v1-pick-zero-web` | 35 | `bench/results/test_website.json` → `pickgoal.zeroJaccardTasks` |
| `v1-prior-x-web` | 1.47× | `bench/results/test_website.json` → `methods.tree_prior.vsRowcol.all.ratioOfMeans` |
| `v1-web-tasks` | 142 | `bench/results/test_website.json` → `counts.tasks` |
| `vocab-tasks` | 1009 | `bench/results/v2/test_website.json` → `config.shortGoal.vocab.tasks` |
| `vocab-words` | 2838 | `bench/results/v2/test_website.json` → `config.shortGoal.vocab.words` |
| `voice-entry-steps` | 2 | `bench/results/v2/test_website.json` → `config.shortGoal.voiceGoal.steps` |
| `voice-min-web` | 1.3 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_voice.secondsPerTask["1.00"].mean` ÷ 60 |
| `voice-noisy-web` | 122.3 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_voice.noisyPerTask.e015.mean` |
| `voice-presses-web` | 22.4 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_voice.pressesPerTask.mean` |
| `voice-reach-web` | 43.9 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_voice.perTask.reachable.mean` |
| `voice-reach-x-web` | 3.45× | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_voice.vsRowcol.reachable.ratioOfMeans` |
| `voice-task` | 78.5 | `bench/results/v2/test_task.json` → `methods.halfnod_tree_saygoal_voice.perTask.all.mean` |
| `voice-web` | 79.0 | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_voice.perTask.all.mean` |
| `voice-x-task` | 2.33× | `bench/results/v2/test_task.json` → `methods.halfnod_tree_saygoal_voice.vsRowcol.all.ratioOfMeans` |
| `voice-x-web` | 2.36× | `bench/results/v2/test_website.json` → `methods.halfnod_tree_saygoal_voice.vsRowcol.all.ratioOfMeans` |
| `web-steps` | 1019 | `bench/results/v2/test_website.json` → `counts.steps` |
| `web-tasks` | 142 | `bench/results/v2/test_website.json` → `counts.tasks` |
<!-- /numbers:sources -->
