# Halfnod

**Browse any website with one switch.**

On real web tasks from the Mind2Web benchmark, a person who scans with a single switch needs about **<!-- numbers:rc-min-web -->3.1<!-- /numbers:rc-min-web --> minutes** per task with standard row-column scanning. With Halfnod and the goal said once on the phone, the same tasks take about **<!-- numbers:voice-min-web -->1.3<!-- /numbers:voice-min-web --> minutes**: <!-- numbers:voice-x-web -->2.36×<!-- /numbers:voice-x-web --> fewer scan steps (<!-- numbers:web-tasks -->142<!-- /numbers:web-tasks --> tasks on websites the ranker never saw, a simulated presser at 1 s per step; the caveats are under [Measured results](#measured-results)).

Halfnod is a Chrome extension and a phone web page. The extension predicts what you are most likely to do next on the page and arranges the scan so the likeliest action is only a step or two away. The phone, an old one is fine, becomes a wireless switch, and it is also where you say what you want to do.

- Live: <https://halfnod.vercel.app>: the playground at [/play](https://halfnod.vercel.app/play), the benchmark at [/bench](https://halfnod.vercel.app/bench), field notes at [/field](https://halfnod.vercel.app/field), the phone switch page at [/switch](https://halfnod.vercel.app/switch), the latency check at [/switch/latency](https://halfnod.vercel.app/switch/latency), and the ranking API
- Extension build: a zip on GitHub [Releases](https://github.com/RaYYeR220/halfnod/releases/latest)
- For reviewers: [JUDGES.md](JUDGES.md) (5-minute path), [CLAIMS.md](CLAIMS.md) (every claim and its evidence), [ITERATIONS.md](ITERATIONS.md) (how testing shaped the build), [MOCKS.md](MOCKS.md) (what is real and what is simulated)

## Who it is for

People who can press only one button: switch users with ALS/MND, cerebral palsy, spinal cord injury, muscular dystrophy or after a stroke. They browse by **scanning**: a highlight steps across the items on screen, about one second per step, and they press when the item they want is lit. With row-column scanning a highlight first steps down rows, a press picks a row, then it steps along that row.

Every item between the person and their target costs a second, and every missed highlight costs a whole round. Typing is the worst of it: on a live Wikipedia task, typing the word "krakow" with a row-column keyboard took <!-- numbers:live-wiki-type-steps -->43<!-- /numbers:live-wiki-type-steps --> steps (<!-- numbers:live-wiki-type-s -->45.3<!-- /numbers:live-wiki-type-s --> s) even for a presser that never misses.

Many switch users can still speak, if not always clearly or for long. Halfnod's design follows from that: **speak for intent, press for control.** You say the goal once ("find a vegetarian lasagne recipe"); every action on the page is still a press you choose. Nothing happens on its own.

## How it works

1. **Read the page.** The extension collects the visible controls (links, buttons, fields, lists, options) with their accessible names and positions. What a field contains is never collected for ranking.
2. **Predict the next action.** A local ranker (a conditional logit over page features, fitted on the Multimodal-Mind2Web train split) scores every control. When allowed, the top <!-- numbers:llm-top-k -->60<!-- /numbers:llm-top-k --> are also sent to a hosted language model through Venice (default <!-- numbers:model -->`openai-gpt-6-luna`<!-- /numbers:model -->), and its ranking is blended in. Without a goal the model still sees the page and your previous actions.
3. **Build the optimal scan tree.** Dynamic programming over the controls in reading order finds the grouping with the fewest expected steps, so the likeliest target is a step or two from the start and unlikely ones are still reachable.
4. **Value cards.** When the blended probability of a field is at least <!-- numbers:tau -->0.50<!-- /numbers:tau -->, a card above the tree types or chooses the whole value in one press: `Type "krakow" into Search Wikipedia`. Values come from the model and from your goal. Below the threshold there is no card, just the tree.
5. **The phone is the switch.** Open the pairing code in the extension, scan it with the phone, and the phone's [/switch](https://halfnod.vercel.app/switch) page becomes one big Press button. Presses travel over a WebRTC data channel, peer-to-peer. Each press carries the phone's own timestamp, and a running clock sync maps it onto the computer's clock, so a press that arrives late still selects what was lit **when you pressed**, not what is lit when the message lands.
6. **The goal by voice.** "Say what you want" on the phone uses the phone browser's dictation and sends the text to the extension over the same channel. A helper can also type a goal in the extension popup.

Commands at the end of every scan: **Next page** (the rest of the page), **Back** (undo the last change or go back a page), **Keyboard** (a scanning keyboard with word completion), **Goal…** (say, type or clear the goal; start and finish a timed task). A Space key or any USB switch that sends a key works as the switch too, and two-switch scanning (one to move, one to select) is an option.

```mermaid
flowchart LR
  subgraph phone["Old phone: halfnod.vercel.app/switch"]
    pressBtn["Press button<br/>timestamped presses"]
    voiceBtn["Say what you want<br/>browser dictation"]
  end
  subgraph chrome["Chrome extension"]
    rtcPeer["Offscreen page<br/>WebRTC peer, clock sync"]
    contentScript["Content script<br/>read page, rank, scan tree, value cards"]
    localRanker["Local ranker<br/>fitted on Mind2Web train"]
  end
  subgraph web["halfnod.vercel.app (Next.js on Vercel)"]
    signalApi["/api/signal<br/>pairing mailbox"]
    rankApi["/api/rank<br/>checks, rate limit, daily cap"]
    playPage["/play<br/>playground"]
  end
  venice["Venice<br/>hosted language model"]
  redisStore[("Redis store")]
  turnRelay["TURN relay"]

  pressBtn -->|"press + phone time, peer-to-peer"| rtcPeer
  voiceBtn -->|"goal text, peer-to-peer"| rtcPeer
  rtcPeer --> contentScript
  contentScript --> localRanker
  pressBtn <-->|"pairing: offer, answer, candidates"| signalApi
  rtcPeer <-->|"pairing: offer, answer, candidates"| signalApi
  contentScript -->|"goal, up to 60 controls, last 10 actions"| rankApi
  rankApi --> venice
  signalApi --> redisStore
  rankApi --> redisStore
  rtcPeer -.-> turnRelay

  classDef notyet stroke-dasharray: 5 5;
  class turnRelay notyet;
```

Solid: shipped and running. Dashed: not there. The hosted API keeps its rate limits, the day's model spend and the pairing mailbox in Redis (Upstash). There is no TURN relay, so phone and computer must be able to reach each other directly (same Wi-Fi or ordinary home and mobile networks usually work; some office and campus networks do not).

## Quick start

You need desktop Chrome and a phone with a browser.

1. **Install the extension.** Download the zip from the latest [release](https://github.com/RaYYeR220/halfnod/releases/latest) and unzip it. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder. Pin Halfnod to the toolbar.
2. **Pair the phone.** Halfnod icon → **Phone switch** → **Pair phone**. Scan the code with the phone's camera. The phone opens the switch page and shows **Connected**; the popup says **Phone connected**. Keep the phone's screen on; it reconnects by itself after a lock.
3. **Timing check.** Halfnod icon → **All options** → **Timing check** → **Start the timing check**. Press when the box marked **Target** lights up, twelve times. Halfnod suggests a time per item from your presses.
4. **Browse.** On any page, press the phone once (or `Alt+Shift+H`) to turn Halfnod on in that tab. Choose **Goal…** → **Say it on your phone**, say what you want, and press when the item you want is lit.

Nothing to install: [/play](https://halfnod.vercel.app/play) replays real Mind2Web tasks in the browser, with you as the switch. No phone at hand? The Space key is the switch while Halfnod is on. To try the phone link without installing anything, open [/switch/latency](https://halfnod.vercel.app/switch/latency) on a computer, scan its code with a phone and press when the box lights up: the page shows how late presses reach the computer (median and 90th percentile), the round trip and your reaction time, and lets you download the samples.

## Measured results

### Mind2Web benchmark

[Multimodal-Mind2Web](https://huggingface.co/datasets/osunlp/Multimodal-Mind2Web) holds real tasks recorded on real websites, with the page snapshot and the correct element for every step. We replay each task with a simulated single-switch user who always presses at the right moment, and count **scan steps per task** (one step is one highlight; the one you press on counts too, though a press usually comes well before that highlight moves on, so a step is at most about one second), with every step of the task counted: clicks, typing values, choosing from lists, and the cost of giving the goal. The main split is `test_website` (<!-- numbers:web-tasks -->142<!-- /numbers:web-tasks --> tasks, <!-- numbers:web-steps -->1019<!-- /numbers:web-steps --> steps, on websites the ranker never saw); `test_task` (<!-- numbers:task-tasks -->177<!-- /numbers:task-tasks --> tasks, <!-- numbers:task-steps -->1339<!-- /numbers:task-steps --> steps) is where the one tuned setting, the value card threshold, was chosen. Full tables: [bench/results/summary.md](bench/results/summary.md).

The honest ladder, from the usual default to the upper bound:

<!-- numbers:ladder -->
| Setup | What the person does | test_website: steps per task | Minutes at 1 s per step | vs row-column | test_task: steps per task | vs row-column |
| :-- | :-- | --: | --: | --: | --: | --: |
| Row-column scan (the usual default today) | presses when the right row, then the right item, is lit | 186.3 | 3.1 | 1.00× | 183.0 | 1.00× |
| Scan tree on page cues only (no model, no goal) | same presses, items grouped by a goal-free ranking | 127.1 | 2.1 | 1.47× | 127.6 | 1.43× |
| Halfnod, no goal | just presses | 124.4 | 2.1 | 1.50× | 125.2 | 1.46× |
| Halfnod, goal spoken on the phone | says a short goal once, then presses | 79.0 | 1.3 | 2.36× | 78.5 | 2.33× |
| Halfnod, whole task sentence given (upper bound) | nothing extra: the exact task text is handed over for free | 68.5 | 1.1 | 2.72× | 68.3 | 2.68× |
| Halfnod, goal typed with the switch | types the short goal on the scanning keyboard, then presses | 342.3 | 5.7 | 0.54× | 322.7 | 0.57× |

Source: `bench/results/v2/test_website.json` and `bench/results/v2/test_task.json` → `methods.<id>.perTask.all.mean`, `.secondsPerTask["1.00"].mean` and `.vsRowcol.all.ratioOfMeans` (ratio of means), for `rowcol`, `tree_prior`, `halfnod_tree_nogoal`, `halfnod_tree_saygoal_voice`, `halfnod_tree_fullgoal`, `halfnod_tree_saygoal_typed`. Mean over 142 and 177 tasks, every step counted, goal entry included.
<!-- /numbers:ladder -->

How to read it:

- **No goal** is already better than row-column, but barely better than a scan tree on page cues alone (<!-- numbers:nogoal-x-web -->1.50×<!-- /numbers:nogoal-x-web --> against <!-- numbers:prior-x-web -->1.47×<!-- /numbers:prior-x-web -->): without knowing what you want, the model adds little.
- **A spoken goal** is the realistic headline: <!-- numbers:voice-web -->79.0<!-- /numbers:voice-web --> steps per task against <!-- numbers:rc-web -->186.3<!-- /numbers:rc-web -->. Saying it is counted as <!-- numbers:voice-entry-steps -->2<!-- /numbers:voice-entry-steps --> steps (start and stop dictation), and the transcript is assumed correct. The goal is a short version of the task, not the task text: lowercased, punctuation and stopwords removed (<!-- numbers:short-goal-words-web -->10.2<!-- /numbers:short-goal-words-web --> words on average).
- **The whole task sentence** is an upper bound: it hands over the exact task text for free.
- **Typing the goal with the switch is worse than no goal at all.** Entering the short goal on the scanning keyboard, even with a <!-- numbers:completion-k -->3<!-- /numbers:completion-k -->-word completion row, costs <!-- numbers:typed-entry-web -->265.3<!-- /numbers:typed-entry-web --> steps on its own, more than a whole row-column task.

A concrete task, <!-- numbers:hero-task -->“Reserve a table at highly rated restaurant in Paris for 2.” (tripadvisor)<!-- /numbers:hero-task -->: <!-- numbers:hero-rc -->121<!-- /numbers:hero-rc --> steps with row-column scanning, <!-- numbers:hero-nogoal -->87<!-- /numbers:hero-nogoal --> with Halfnod and no goal, <!-- numbers:hero-voice -->32<!-- /numbers:hero-voice --> with the goal spoken.

**Per action.** Clicks get much cheaper with any ranking; typing only gets cheap when the goal holds the value, because then a value card types it in one press:

<!-- numbers:per-action -->
| Action, test_website | Row-column | Halfnod, no goal | Halfnod, spoken goal | Halfnod, whole sentence (upper bound) |
| :-- | --: | --: | --: | --: |
| Click a link or button (n = 577) | 19.1 | 5.8 | 4.1 | 4.0 |
| Type a value (reach the field, then type) (n = 118) | 77.9 | 73.0 | 27.0 | 16.8 |
| Choose from a list (reach it, then choose) (n = 68) | 18.1 | 10.7 | 6.0 | 6.7 |

Mean steps per action over reachable steps. Source: `bench/results/v2/test_website.json` → `methods.<id>.perOp.<op>.reachable.mean`.
<!-- /numbers:per-action -->

**Noisy presses.** Real presses are sometimes late or early. With a simple error model the gap holds:

<!-- numbers:noisy -->
| test_website, steps per task | Perfect presser | 5% of presses mistimed | 15% of presses mistimed |
| :-- | --: | --: | --: |
| Row-column | 186.3 | 216.4 | 320.1 |
| Halfnod, no goal | 124.4 | 143.5 | 194.7 |
| Halfnod, spoken goal | 79.0 | 90.8 | 122.3 |
| Halfnod, whole sentence (upper bound) | 68.5 | 78.8 | 106.7 |

Expected steps per task when each press is mistimed with that probability and each mistake costs an undo of 2 steps plus a retry. Source: `bench/results/v2/test_website.json` → `methods.<id>.noisyPerTask.{e005,e015}.mean`, `config.noise`. For scale: when six people with cerebral palsy picked letters with one switch, timing errors averaged 15.3% and 14.0% in the two conditions, and the scan periods they chose for themselves averaged 1.55 s (range 1.2–2.25 s), so real times run longer than 1 s per step suggests ([Simpson, Koester & LoPresti (2006)](https://kpronline.com/files/Evaluation-of-an-adaptive-row-column-scanning-system.pdf), *Technology and Disability* 18, 127–138, Table 7).
<!-- /numbers:noisy -->

**Unreachable steps.** In <!-- numbers:unreach-web -->256<!-- /numbers:unreach-web --> of <!-- numbers:web-steps -->1019<!-- /numbers:web-steps --> `test_website` steps (<!-- numbers:unreach-pct-web -->25.1%<!-- /numbers:unreach-pct-web -->; <!-- numbers:unreach-task -->218<!-- /numbers:unreach-task --> of <!-- numbers:task-steps -->1339<!-- /numbers:task-steps -->, <!-- numbers:unreach-pct-task -->16.3%<!-- /numbers:unreach-pct-task --> in `test_task`) the recorded target is not something any scanner could offer: it fails the interactive-element filter, or the step has no target. Those steps are charged the same for every method (<!-- numbers:unreach-charge-web -->35.1<!-- /numbers:unreach-charge-web --> steps per task on `test_website`) and stay in every number above. Leaving them out would make Halfnod look better (<!-- numbers:voice-reach-web -->43.9<!-- /numbers:voice-reach-web --> against <!-- numbers:rc-reach-web -->151.2<!-- /numbers:rc-reach-web --> steps, <!-- numbers:voice-reach-x-web -->3.45×<!-- /numbers:voice-reach-x-web -->); we do not use that number as a headline.

**What the shipped default is.** The rows above use Halfnod's scan tree. The extension's default menu is that tree with value cards on top only when their probability clears <!-- numbers:tau -->0.50<!-- /numbers:tau --> and no cards for plain clicks. That exact menu is not its own benchmark row; it sits between the plain tree (<!-- numbers:voice-web -->79.0<!-- /numbers:voice-web -->) and the gated deck with value cards gated too (<!-- numbers:ablation-voice-web -->79.2<!-- /numbers:ablation-voice-web -->), both with a spoken goal. The live-site runs below use the shipped default.

### Live websites

The same extension build on <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> live public sites, driven by an oracle presser: a script that knows the path and presses the moment the right item is lit, through the same press message the phone uses. Row-column scanning against Halfnod with the goal sent from the phone. Steps and presses come from the extension's own session log.

<!-- numbers:live-bench -->
| Task | Site | Actions | Row-column steps | Halfnod steps | Row-column presses | Halfnod presses | Row-column s | Halfnod s | Model answer, median s |
| :-- | :-- | --: | --: | --: | --: | --: | --: | --: | --: |
| wikipedia | en.wikipedia.org | 4 | 64 | 6 | 22 | 8 | 69.9 | 11.0 | 1.0 |
| timeanddate | timeanddate.com | 5 | 99 | 44 | 30 | 18 | 104.2 | 51.4 | 1.3 |
| tmdb | themoviedb.org | 5 | 59 | 26 | 23 | 10 | 67.0 | 31.1 | 1.9 |
| bbcfood | bbc.co.uk/food | 5 | 79 | 39 | 28 | 18 | 85.8 | 45.4 | 1.5 |
| pydocs | docs.python.org | 4 | 52 | 26 | 25 | 18 | 57.0 | 30.4 | 2.2 |
| arxiv | arxiv.org | 5 | 50 | 12 | 24 | 10 | 54.7 | 17.4 | 1.4 |
| **Total (6 tasks done in both modes)** |  |  | **403** | **153** | **152** | **82** | **439** | **187** |  |

Source: `field/live-bench.json` (oracle presser on live sites, Dec 11/12) → `tasks[].runs.{rowcol,halfnod}.{steps,presses,seconds}`, `runs.halfnod.ai.medianMs`. One run per mode.
<!-- /numbers:live-bench -->

Over the <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> tasks: <!-- numbers:live-rc-steps -->403<!-- /numbers:live-rc-steps --> steps against <!-- numbers:live-hn-steps -->153<!-- /numbers:live-hn-steps --> (<!-- numbers:live-x -->2.63×<!-- /numbers:live-x --> fewer), <!-- numbers:live-rc-presses -->152<!-- /numbers:live-rc-presses --> presses against <!-- numbers:live-hn-presses -->82<!-- /numbers:live-hn-presses -->. Model answers from the production API had per-task medians of <!-- numbers:live-model-s -->1.0–2.2<!-- /numbers:live-model-s --> s. One run per mode on pages that change: read single tasks with care (see [field/live-bench.md](field/live-bench.md)).

### Sessions with people

Not run yet. The protocol for the first sessions (the same six tasks, each done with row-column scanning and with Halfnod, the phone as the only switch, the scan speed set by the timing check) is ready: [field/PROTOCOL.md](field/PROTOCOL.md).

<!-- numbers:field-sessions -->
not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)
<!-- /numbers:field-sessions -->

Phone switch latency on a real phone ([/switch/latency](https://halfnod.vercel.app/switch/latency)):

<!-- numbers:phone-latency -->
not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)
<!-- /numbers:phone-latency -->

## What we threw away because of the numbers

- **Our own 3-card deck.** Halfnod started as a deck: the <!-- numbers:deck-k -->3<!-- /numbers:deck-k --> likeliest actions as big cards, then "Something else" and the tree. In iteration 1 the deck lost to the plain tree in every goal regime, by <!-- numbers:v1-deck-gap -->1.2–11.9<!-- /numbers:v1-deck-gap --> steps per task: a miss costs more than a hit saves. A confidence gate (iteration 2) only brought it back to parity (<!-- numbers:gated-voice-web -->80.9<!-- /numbers:gated-voice-web --> against the tree's <!-- numbers:voice-web -->79.0<!-- /numbers:voice-web --> with a spoken goal). We demoted it: the default is the tree, with value cards only when confident. The deck stays as an option for comparison sessions.
- **Typing the goal with the switch.** <!-- numbers:typed-entry-web -->265.3<!-- /numbers:typed-entry-web --> steps just to enter it, <!-- numbers:typed-web -->342.3<!-- /numbers:typed-web --> per task (<!-- numbers:typed-x-web -->0.54×<!-- /numbers:typed-x-web --> of row-column's speed). Voice on the phone became the way to give a goal.
- **Goals suggested by the model.** Picking one of six suggested goals made things worse than no goal (<!-- numbers:v1-pick-web -->131.0<!-- /numbers:v1-pick-web --> against <!-- numbers:v1-nogoal-web -->124.4<!-- /numbers:v1-nogoal-web --> steps per task); the suggestions shared few words with the real task (mean overlap <!-- numbers:v1-pick-jaccard-web -->0.09<!-- /numbers:v1-pick-jaccard-web -->, none at all for <!-- numbers:v1-pick-zero-web -->35<!-- /numbers:v1-pick-zero-web --> of <!-- numbers:v1-web-tasks -->142<!-- /numbers:v1-web-tasks --> tasks).
- **A slow model.** In the pilot, `mistral-small-3-2-24b-instruct` answered in a median <!-- numbers:pilot-mistral-s -->3.4<!-- /numbers:pilot-mistral-s --> s, too slow for a scan that moves every second.
- **A leak in our own pipeline.** Our first extraction kept the correct element even when it failed the interactive filter, a perfect tell on <!-- numbers:leak-pct-web -->21.7%<!-- /numbers:leak-pct-web --> of `test_website` steps. Every method now scans the same candidates, and the unreachable steps are charged equally.

The full story, in order: [ITERATIONS.md](ITERATIONS.md).

## Privacy

Halfnod reads pages in your browser. What leaves it, and when:

- **Nothing is sent** on a page that shows a password field (or a visible login form holding one), on sites you exclude in the options (subdomains included), in row-column mode, or when **Ask the ranking service** is off. The extension then ranks with its local ranker only.
- **Otherwise, per ranking**, the extension sends to `halfnod.vercel.app/api/rank`:
  - the goal, if one is set;
  - up to <!-- numbers:llm-top-k -->60<!-- /numbers:llm-top-k --> visible controls, the likeliest by the local ranker, each as its kind (tag and role), its name as a screen reader would announce it (at most 60 characters), its label and placeholder if any (at most 60), its field name if any (at most 40), its input type, and its position on the page;
  - short descriptions of your last 10 actions, such as `[button]  Search -> CLICK` or `[input]  Search Wikipedia -> TYPE: krakow`. A value typed into a field that looks like a password, email, phone number, card, address, postcode, birth date or IBAN is replaced by `[private]`.
- **Never sent:** page text other than control names, link addresses, cookies, what fields on the page contain, the site's address, your profile values (they fill value chips locally).
- **The server keeps nothing from the page.** It passes the request to the model and logs only the status, how many controls were sent and ranked, the latency and the cost. To rate-limit, it counts requests per short hash of the client address for 10 minutes, and it adds up the day's model spend.
- **The phone link.** Presses and the goal text go from phone to computer over an encrypted WebRTC data channel, peer-to-peer. The pairing mailbox only relays connection setup (offer, answer and network candidates, which include IP addresses) and drops it after 10 minutes. A public STUN server (Google's) tells each side its public address.
- **Dictation** uses the phone browser's own speech recognition; depending on the browser, audio may be processed by the browser maker's servers. Halfnod receives only the text.
- **The session log** (for timed tasks and field sessions) stays in the extension's storage until you export or clear it. It notes the site of each event, but never what you typed or the goal text: only lengths, and where the goal came from.

The code: [`apps/extension/src/shared/predict.ts`](apps/extension/src/shared/predict.ts) (what a ranking request holds), [`apps/extension/src/content/menus.ts`](apps/extension/src/content/menus.ts) (`[private]`), [`apps/extension/src/content/harvest.ts`](apps/extension/src/content/harvest.ts) (password pages), [`apps/web/src/app/api/rank/route.ts`](apps/web/src/app/api/rank/route.ts) and [`apps/web/src/lib/validate.ts`](apps/web/src/lib/validate.ts) (what the server accepts and logs).

## Honest limits

- **Not yet tested with switch users.** The benchmark uses a simulated presser, the live-site runs an oracle presser, and the first field session is one person, the builder, who is not a switch user. We make no claim about how switch users will fare until they have used it.
- **Dictation is assumed accurate in the benchmark.** A spoken goal is counted as <!-- numbers:voice-entry-steps -->2<!-- /numbers:voice-entry-steps --> steps with a perfect transcript. Real recognition, especially of dysarthric speech, will be worse, and a misheard goal can cost more than no goal.
- **No TURN relay.** If the phone and the computer cannot reach each other directly, the phone switch does not connect. The keyboard and USB switches still work.
- **Chrome only** (desktop). The phone page is built for Chrome on Android and Safari on iPhone; neither has been tried by a switch user yet.
- **Scores depend on a hosted model.** Rankings come partly from a third-party model through Venice; its answers can change, fail or be refused, and then Halfnod falls back to the local ranker. The API has a daily spend cap; when it is reached, predictions are local until midnight UTC.
- **No phone latency number yet.** The press-time correction is tested end to end with a simulated late press and a real WebRTC link between two browsers, but the lag of a real phone over Wi-Fi has not been measured.
- **No sessions with people yet.** Every result here comes from a simulated or scripted presser; nobody who uses a switch has tried Halfnod.
- **Not a medical device**, and not a replacement for an assessment by an AAC or occupational therapy professional.
- **Mind2Web is snapshots.** Pages in the benchmark are recorded, not live; the live-site runs cover <!-- numbers:live-tasks -->6<!-- /numbers:live-tasks --> sites, one run per mode.

## Repository layout

```
apps/extension     Chrome extension (WXT, Preact): reads the page, ranks, scans, value cards,
                   options (timing check, session log, exclusions), phone link in an offscreen page
apps/web           Next.js app on Vercel: the site (/, /bench, /field, /privacy), /play (playground),
                   /switch (phone switch and dictation), /switch/latency, /api/rank (ranking proxy
                   with limits), /api/signal (pairing mailbox)
packages/engine    shared core: candidate filter, feature ranker and its weights, model request,
                   parsing and blending, optimal scan tree, row-column and linear scans,
                   scanner clock, scanning keyboard and option entry
bench              benchmark harness in TypeScript (methods, trees, report) and the data
                   pipeline in Python (bench/py)
bench/results      result files and summary.md
field              live-site bench (oracle presser) and the field session protocol
scripts            render-docs.ts: puts the numbers from the result files into these docs;
                   site-data.ts: the same numbers for the website
```

Tests: `pnpm -r test` runs the unit tests of all four packages (374 at commit `2f06e06`: engine 151, extension 105, web 91, bench 27); `pnpm -F extension e2e` runs 23 end-to-end tests in Chromium with the extension loaded, against local fixture pages and the real signaling handlers; `pnpm -F web e2e` builds the site and runs its end-to-end tests (the playground, the landing with and without JavaScript, every link, axe on every page); `python -m pytest bench/py` runs the 23 data pipeline tests.

## Reproduce

Requirements: Node 24+, pnpm, Python 3.11+. The data comes from Hugging Face (text columns only; screenshots are not downloaded).

```sh
pnpm install
pnpm -r test
pnpm -F extension e2e

# Data: Multimodal-Mind2Web, written to bench/data/
python -m venv bench/py/.venv
. bench/py/.venv/bin/activate              # Windows: bench\py\.venv\Scripts\activate
pip install -r bench/py/requirements.txt
python -I bench/py/extract.py --split test_task
python -I bench/py/extract.py --split test_website
python -I bench/py/extract.py --split test_domain              # only read to keep test texts out of the typing vocabulary
python -I bench/py/extract.py --split train --max-tasks 300    # train_sub, for the ranker fit
python -I bench/py/train_vocab.py                              # completion vocabulary from train task texts
python -I bench/py/mindact_scores.py                           # MindAct baseline scores
python -m pytest bench/py

# Ranker fit (writes packages/engine/src/rank/weights.*.json and bench/results/ranker.json)
pnpm -F bench featurize --split train_sub
pnpm -F bench featurize --split test_task
python bench/py/fit_ranker.py --train train_sub --eval test_task

```

Model pilot and benchmark (paid model calls, needs `VENICE_API_KEY`):

<!-- numbers:pilot-command -->
```sh
pnpm -F bench pilot --split test_task --steps 40 --models qwen-4-35b-a3b,openai-gpt-6-luna,claude-haiku-5-5,gemini-3-5-flash-lite,mistral-small-3-2-24b-instruct --max-usd 0.60
```
<!-- /numbers:pilot-command -->

```sh
pnpm -F bench run run --split test_task       # chooses the value card threshold
pnpm -F bench run run --split test_website    # takes it from results/v2/test_task.json
pnpm -F bench report                          # bench/results/summary.md

# Live sites, oracle presser, production API (writes field/live-bench.json and .md)
pnpm -F extension bench:live

# Docs: put the numbers from the result files into the docs, then check them
pnpm run docs
pnpm run docs:check
```

The benchmark caches model answers in `bench/.llm-cache`, keeps a spend ledger and stops at its cap (`--max-usd`). A run from an empty cache makes <!-- numbers:bench-calls-v2 -->7975<!-- /numbers:bench-calls-v2 --> model calls for both splits, <!-- numbers:bench-list-usd-v2 -->$1.32<!-- /numbers:bench-list-usd-v2 --> at list price; our iteration 2 paid <!-- numbers:paid-v2 -->$0.38<!-- /numbers:paid-v2 --> because iteration 1's answers were cached.

Every number in this README, [CLAIMS.md](CLAIMS.md), [CHALLENGE_CHECKLIST.md](CHALLENGE_CHECKLIST.md), [ITERATIONS.md](ITERATIONS.md), [JUDGES.md](JUDGES.md) and [MOCKS.md](MOCKS.md) sits between `<!-- numbers:NAME -->` markers and is written by `scripts/render-docs.ts` from the files above. The website reads the same numbers from `apps/web/src/data/site-numbers.json`, written by the same command. `pnpm run docs:check` fails when a doc or the website's numbers and the result files disagree; `pnpm run docs --list` shows each value with the file and JSON path it comes from.

## Environment

| Variable | Used by | Default | What it does |
| :-- | :-- | :-- | :-- |
| `VENICE_API_KEY` | `apps/web`, `bench` | none (required) | Key for the Venice API. Without it `/api/rank` answers 503 and the extension ranks locally. |
| `HALFNOD_MODEL` | `apps/web` | `openai-gpt-6-luna` | Model id on Venice. |
| `DAILY_USD_CAP` | `apps/web` | `2` | Model spend per UTC day; above it `/api/rank` answers 429 until midnight UTC. |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) | `apps/web` | in-memory store per server instance | Redis for rate limits, the spend cap and the pairing mailbox. Set on the hosted API; the default is for local development. |
| `HALFNOD_ORIGINS` | `apps/web` | none | Extra browser origins allowed to call the API, comma-separated (Chrome extension origins and the site's own origin are always allowed). |
| `HN_INTERVAL_MS`, `HN_MODES`, `HEADED` | live bench | `1000`, `rowcol,halfnod`, off | Scan interval, which modes to run, and a visible browser for `bench:live`. |

`apps/web/.env.example` lists the web variables.

## License, data and citation

Code: [MIT](LICENSE).

The benchmark uses **Multimodal-Mind2Web** by the OSU NLP Group ([dataset](https://huggingface.co/datasets/osunlp/Multimodal-Mind2Web), OpenRAIL license) and the MindAct candidate scores published with [Mind2Web](https://huggingface.co/datasets/osunlp/Mind2Web). The data is downloaded by the scripts above and is not part of this repository. If you use the benchmark, please cite:

```bibtex
@inproceedings{deng2023mind2web,
  title     = {Mind2Web: Towards a Generalist Agent for the Web},
  author    = {Deng, Xiang and Gu, Yu and Zheng, Boyuan and Chen, Shijie and Stevens, Samuel and Wang, Boshi and Sun, Huan and Su, Yu},
  booktitle = {Advances in Neural Information Processing Systems (NeurIPS)},
  year      = {2023}
}
```

Fonts: Atkinson Hyperlegible Next in the extension and the playground's light look, Figtree and Geist Mono on the website (all SIL Open Font License), Clash Display for the website's headings (Indian Type Foundry, ITF Free Font License).
