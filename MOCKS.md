# Real and simulated

Where Halfnod's evidence uses the real thing and where it uses a stand-in. If a number in the README rests on a stand-in, it is listed here.

## The person

| Where | Real or simulated | What that means |
| :-- | :-- | :-- |
| Mind2Web benchmark | **Simulated presser** that never misses. Mistakes come only from an error model: each press mistimed with probability <!-- numbers:noise-e-low -->0.05<!-- /numbers:noise-e-low --> or <!-- numbers:noise-e -->0.15<!-- /numbers:noise-e -->, each mistake an undo of <!-- numbers:noise-undo -->2<!-- /numbers:noise-undo --> steps plus a retry. | No reaction time, fatigue or misreading of labels. Steps are the measure; seconds are steps times the interval. |
| Live-site runs | **Oracle presser**: a script that knows the gold path and presses the moment the right item is lit, through the same press message a phone press uses, stamped with the moment it pressed. | Real pages, real extension, real production API; the person is still not real. Seconds are real wall-clock time, without human reaction time. |
| End-to-end tests | **Stand-in phone page** in the same browser, running the real phone link code; key presses for the Space and two-switch tests. | Tests the code paths, not the hand. The 300 ms late press is an injected delay. |
| Sessions with people | **Not run yet.** The protocol is in field/PROTOCOL.md. | Status: <!-- numbers:field-sessions-status -->not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)<!-- /numbers:field-sessions-status -->. |
| Switch users | **Not yet.** | No claim about switch users until they have used it. |

## The goal

| Where | Real or simulated | What that means |
| :-- | :-- | :-- |
| Mind2Web benchmark, spoken goal | **Modeled**: <!-- numbers:voice-entry-steps -->2<!-- /numbers:voice-entry-steps --> steps (start and stop dictation), transcript assumed correct. The words are the task text lowercased, without punctuation and stopwords. | Real dictation will mishear some goals, especially with dysarthric speech, and people phrase goals their own way. |
| Mind2Web benchmark, typed goal | **Simulated** row-column scanning keyboard with a <!-- numbers:completion-k -->3<!-- /numbers:completion-k -->-word completion row (vocabulary from train task texts only). | Counted press by press; it is how we know typing the goal does not pay. |
| Mind2Web benchmark, whole sentence | **Upper bound**: the exact task text, given for free. | Not something a user can do; it bounds what a perfect goal is worth. |
| Live-site runs | **Injected**: the goal sentence is sent as a phone goal message right after Start task, no speech involved. | The rest of the path (message, goal, value cards) is real. |
| Product | **Real**: the phone browser's own speech recognition (Web Speech API). | Accuracy depends on the browser and the speaker; we make no accuracy claim. |

## The pages

| Where | Real or simulated | What that means |
| :-- | :-- | :-- |
| Mind2Web benchmark | **Recorded snapshots** (cleaned HTML and element boxes) of real websites, with the correct element for every step. | Pages do not change, load or pop up dialogs. An option's position in a list is estimated from the list's text. Steps whose recorded target no scanner could offer are charged by a fixed rule, the same for every method. |
| Live-site runs and the extension | **Live pages.** | Pages change between runs: one run per mode, read single tasks with care. |
| End-to-end tests | **Fixture pages** served locally (a shop, a login page and others). | Built to exercise specific cases. |
| [Playground](https://halfnod.vercel.app/play) and the replay on the front page | **Mind2Web screenshots and recorded steps**, replayed in the browser. | A replay of the benchmark, not live browsing. Areas that show a person or a name are blurred. |

## The model and the services

| Part | Real or simulated | What that means |
| :-- | :-- | :-- |
| Ranking model in the benchmark | **Real** hosted model (<!-- numbers:model -->`openai-gpt-6-luna`<!-- /numbers:model --> through Venice), answers cached in `bench/.llm-cache`. | Rerunning from the cache is exact; from an empty cache the model may answer differently. |
| Ranking model in the live-site runs and the product | **Real**, through the production API. | Latency and refusals are real. |
| Ranking API in end-to-end tests | **Stand-in** that ranks a chosen element first, or answers "over budget" or an unreadable answer on purpose. | Tests the extension's handling, not the model. |
| MindAct baseline | **Real** published candidate scores from Mind2Web. | It reads the task text, so compare it with the whole-sentence rows. |
| Pairing mailbox, rate limit, daily spend cap | **Real**, in Redis (Upstash) on the hosted API. | One count for all server instances. Local runs without Redis credentials use an in-memory store. |
| Signaling in end-to-end tests | **The real `/api/signal` handlers** behind a local server, with the in-memory store. | Same handlers as production, different store. |
| Network path between phone and computer | **Real WebRTC**, a public STUN server, **no TURN relay**. | Networks that block direct connections cannot pair. |
| Phone switch latency | **Not measured on a real phone yet**: <!-- numbers:phone-latency-status -->not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)<!-- /numbers:phone-latency-status -->. | The correction for late presses is tested with an injected delay only. |
