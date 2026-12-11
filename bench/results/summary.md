# Halfnod benchmark results

Single-switch scan steps (one step is one scan interval, about one second) to complete Multimodal-Mind2Web tasks, with standard scanning and with Halfnod. Every number below is read from the JSON files in this folder: iteration 2 from `v2/*.json`, iteration 1 from `*.json`.

All methods scan the same candidates: elements that pass the interactive filter and have a non-empty box. Steps whose target is not a candidate are charged the same for every method (a row-column scan to the last candidate of the target's page, plus the text entry) and are counted in "all steps"; "reachable" leaves them out.

## Iteration 2: realistic goal entry and a gated deck

- `v2/test_website.json`: model `openai-gpt-6-luna`, code `a371532`, run 2026-12-11T11:25:29.153Z; gated deck τ = 0.50, ablation τ = 0.50 (frozen from results/v2/test_task.json)
- `v2/test_task.json`: model `openai-gpt-6-luna`, code `a371532`, run 2026-12-11T11:20:15.056Z; gated deck τ = 0.50, ablation τ = 0.50 (tuned on this split (full goal))

- **Short goal**: the task text lowercased, without punctuation (numbers, times, dates and prices such as "08817", "2:30" and "$25-60" keep theirs) and without the 179 NLTK English stopwords, in task order. The ranker and the model get it instead of the task text; value chips come from it (the same extraction as for the full goal, so capitalised names are no longer found) and from the model.
- **Short goal, typed**: entered once per task on the scanning keyboard with a completion row of 3 words from the words of the 1009 Multimodal-Mind2Web train task texts (2838 words, most frequent first; no test task text is in it), then enter. Its steps are added once per task.
- **Short goal, dictated**: the same short goal by voice dictation, 2 steps once per task (start and stop dictation), with a correct transcript assumed. This is for switch users who can speak (dictation for intent, switch for control).
- **Gated deck**: the deck keeps only the cards whose blended probability is at least τ, plus every card that types or chooses an exact value; when no card qualifies there is no deck and the step starts in the scan tree. τ = 0.50 is the value in {0.2, 0.3, 0.4, 0.5, 0.6} with the lowest mean steps per task on test_task with the full goal; it is then frozen for the other split. An ablation gates value cards like the other cards (its τ chosen the same way).
- Picked goal and full goal are as in iteration 1; the full goal is still an upper bound (the task text for free).

### test_website: steps per task by UI and goal regime

Row-column scan: 186.3 steps per task; scan tree on page cues only: 127.1. Cells: mean steps per task (all steps, goal entry included) and, in brackets, row-column steps over method steps (ratio of means).

| UI | no goal | picked goal | short goal, typed | short goal, dictated | full goal (upper bound) |
| :-- | --: | --: | --: | --: | --: |
| Halfnod tree | 124.4 (1.50×) | 131.0 (1.42×) | 342.3 (0.54×) | 79.0 (2.36×) | 68.5 (2.72×) |
| Halfnod deck | 134.6 (1.38×) | 141.9 (1.31×) | 344.3 (0.54×) | 81.0 (2.30×) | 69.7 (2.67×) |
| Halfnod gated deck | 128.6 (1.45×) | 136.2 (1.37×) | 344.2 (0.54×) | 80.9 (2.30×) | 69.6 (2.68×) |
| Halfnod gated deck, value cards gated too (ablation, τ = 0.50) | 124.5 (1.50×) | 132.6 (1.40×) | 342.6 (0.54×) | 79.2 (2.35×) | 68.3 (2.73×) |

### test_website: all methods

| Method | Steps per task, mean / median | Reachable steps only, mean | Seconds per task at 1.0 s | Noisy steps per task (e=0.15) | Presses per task | vs row-column: ratio of means / mean of ratios |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 324.1 / 264.5 | 289.0 | 324.1 | 478.6 | 29.5 | 0.57× / 0.64× |
| Row-column scan | 186.3 / 160.0 | 151.2 | 186.3 | 320.1 | 34.9 | 1.00× / 1.00× |
| Scan tree, page cues only | 127.1 / 113.0 | 91.9 | 127.1 | 202.4 | 38.0 | 1.47× / 1.63× |
| Scan tree, MindAct ranker (full goal) | 122.3 / 110.5 | 87.1 | 122.3 | 196.8 | 38.7 | 1.52× / 1.89× |
| Halfnod tree, no goal | 124.4 / 115.5 | 89.3 | 124.4 | 194.7 | 34.3 | 1.50× / 1.67× |
| Halfnod deck, no goal | 134.6 / 124.5 | 99.5 | 134.6 | 222.9 | 36.2 | 1.38× / 1.46× |
| Halfnod gated deck, no goal | 128.6 / 120.0 | 93.4 | 128.6 | 205.4 | 36.0 | 1.45× / 1.58× |
| Halfnod tree, picked goal | 131.0 / 116.0 | 95.8 | 131.0 | 207.0 | 38.5 | 1.42× / 1.51× |
| Halfnod deck, picked goal | 141.9 / 128.0 | 106.7 | 141.9 | 238.1 | 41.1 | 1.31× / 1.35× |
| Halfnod gated deck, picked goal | 136.2 / 124.5 | 101.0 | 136.2 | 222.3 | 41.1 | 1.37× / 1.44× |
| Halfnod tree, short goal, typed | 342.3 / 313.5 | 307.2 | 342.3 | 514.4 | 93.1 | 0.54× / 0.55× |
| Halfnod deck, short goal, typed | 344.3 / 313.5 | 309.1 | 344.3 | 522.7 | 92.6 | 0.54× / 0.54× |
| Halfnod gated deck, short goal, typed | 344.2 / 314.0 | 309.1 | 344.2 | 520.6 | 93.6 | 0.54× / 0.54× |
| Halfnod tree, short goal, dictated | 79.0 / 64.0 | 43.9 | 79.0 | 122.3 | 22.4 | 2.36× / 3.30× |
| Halfnod deck, short goal, dictated | 81.0 / 64.0 | 45.8 | 81.0 | 130.6 | 21.9 | 2.30× / 3.72× |
| Halfnod gated deck, short goal, dictated | 80.9 / 62.5 | 45.8 | 80.9 | 128.5 | 22.9 | 2.30× / 3.44× |
| Halfnod tree, full goal (upper bound) | 68.5 / 56.5 | 33.3 | 68.5 | 106.7 | 18.1 | 2.72× / 3.88× |
| Halfnod deck, full goal (upper bound) | 69.7 / 57.0 | 34.5 | 69.7 | 112.6 | 17.2 | 2.67× / 4.94× |
| Halfnod gated deck, full goal (upper bound) | 69.6 / 58.0 | 34.4 | 69.6 | 111.1 | 18.2 | 2.68× / 4.47× |

The 10 iteration 1 methods, recomputed in this run, match iteration 1's `test_website.json` exactly (mean steps per task, all and reachable).

### test_website: change against iteration 1

| Method (iteration 2) | Steps per task | Compared with (iteration 1) | Its steps per task | Change in steps | Iteration 1 steps over iteration 2 steps | Noisy steps (e=0.15) | Its noisy steps |
| :-- | --: | :-- | --: | --: | --: | --: | --: |
| Halfnod gated deck, no goal | 128.6 | Halfnod deck, no goal | 134.6 | −6.0 | 1.05× | 205.4 | 222.9 |
| Halfnod gated deck, no goal | 128.6 | Halfnod tree, no goal | 124.4 | +4.2 | 0.97× | 205.4 | 194.7 |
| Halfnod gated deck, picked goal | 136.2 | Halfnod deck, picked goal | 141.9 | −5.7 | 1.04× | 222.3 | 238.1 |
| Halfnod gated deck, picked goal | 136.2 | Halfnod tree, picked goal | 131.0 | +5.2 | 0.96× | 222.3 | 207.0 |
| Halfnod gated deck, full goal (upper bound) | 69.6 | Halfnod deck, full goal (upper bound) | 69.7 | −0.1 | 1.00× | 111.1 | 112.6 |
| Halfnod gated deck, full goal (upper bound) | 69.6 | Halfnod tree, full goal (upper bound) | 68.5 | +1.1 | 0.98× | 111.1 | 106.7 |
| Halfnod tree, short goal, typed | 342.3 | Halfnod tree, no goal | 124.4 | +217.9 | 0.36× | 514.4 | 194.7 |
| Halfnod tree, short goal, typed | 342.3 | Halfnod tree, picked goal | 131.0 | +211.4 | 0.38× | 514.4 | 207.0 |
| Halfnod gated deck, short goal, typed | 344.2 | Halfnod tree, no goal | 124.4 | +219.8 | 0.36× | 520.6 | 194.7 |
| Halfnod tree, short goal, dictated | 79.0 | Halfnod tree, no goal | 124.4 | −45.4 | 1.57× | 122.3 | 194.7 |
| Halfnod tree, short goal, dictated | 79.0 | Halfnod tree, picked goal | 131.0 | −52.0 | 1.66× | 122.3 | 207.0 |
| Halfnod gated deck, short goal, dictated | 80.9 | Halfnod tree, no goal | 124.4 | −43.5 | 1.54× | 128.5 | 194.7 |
| Halfnod gated deck, short goal, dictated | 80.9 | Halfnod tree, full goal (upper bound) | 68.5 | +12.4 | 0.85× | 128.5 | 106.7 |

### test_website: where the steps go

Mean steps per task. Goal entry is paid once per task; TYPE and SELECT steps include reaching the field, with the entry itself in brackets.

| Method | Goal entry | CLICK steps | TYPE steps (typing the value) | SELECT steps (choosing the option) | Total | Unreachable-step charges (inside the op columns) |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 0.0 | 230.9 | 74.4 (58.0) | 18.9 (3.0) | 324.1 | 35.1 |
| Row-column scan | 0.0 | 111.1 | 65.7 (58.0) | 9.5 (3.0) | 186.3 | 35.1 |
| Scan tree, page cues only | 0.0 | 59.7 | 61.4 (58.0) | 6.0 (3.0) | 127.1 | 35.1 |
| Scan tree, MindAct ranker (full goal) | 0.0 | 54.8 | 61.5 (58.0) | 6.0 (3.0) | 122.3 | 35.1 |
| Halfnod tree, no goal | 0.0 | 56.9 | 61.5 (58.5) | 6.0 (3.3) | 124.4 | 35.1 |
| Halfnod deck, no goal | 0.0 | 64.6 | 63.2 (58.5) | 6.8 (3.3) | 134.6 | 35.1 |
| Halfnod gated deck, no goal | 0.0 | 59.4 | 62.8 (58.5) | 6.4 (3.3) | 128.6 | 35.1 |
| Halfnod tree, picked goal | 2.4 | 59.9 | 62.3 (58.8) | 6.4 (3.4) | 131.0 | 35.1 |
| Halfnod deck, picked goal | 2.4 | 68.0 | 64.1 (58.8) | 7.3 (3.4) | 141.9 | 35.1 |
| Halfnod gated deck, picked goal | 2.4 | 63.1 | 63.7 (58.8) | 7.0 (3.4) | 136.2 | 35.1 |
| Halfnod tree, short goal, typed | 265.3 | 49.9 | 23.4 (20.9) | 3.7 (1.5) | 342.3 | 35.1 |
| Halfnod deck, short goal, typed | 265.3 | 51.3 | 24.4 (20.6) | 3.3 (1.2) | 344.3 | 35.1 |
| Halfnod gated deck, short goal, typed | 265.3 | 51.8 | 23.9 (20.6) | 3.2 (1.2) | 344.2 | 35.1 |
| Halfnod tree, short goal, dictated | 2.0 | 49.9 | 23.4 (20.9) | 3.7 (1.5) | 79.0 | 35.1 |
| Halfnod deck, short goal, dictated | 2.0 | 51.3 | 24.4 (20.6) | 3.3 (1.2) | 81.0 | 35.1 |
| Halfnod gated deck, short goal, dictated | 2.0 | 51.8 | 23.9 (20.6) | 3.2 (1.2) | 80.9 | 35.1 |
| Halfnod tree, full goal (upper bound) | 0.0 | 49.6 | 14.8 (12.6) | 4.0 (1.8) | 68.5 | 35.1 |
| Halfnod deck, full goal (upper bound) | 0.0 | 50.6 | 15.4 (12.2) | 3.7 (1.5) | 69.7 | 35.1 |
| Halfnod gated deck, full goal (upper bound) | 0.0 | 51.0 | 15.0 (12.2) | 3.6 (1.5) | 69.6 | 35.1 |

### test_website: steps per action (reachable steps, mean / median; then mean over all steps)

| Method | CLICK (n=577) | TYPE (n=118) | SELECT (n=68) | CLICK, all (n=827) | TYPE, all (n=120) | SELECT, all (n=72) |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 48.6 / 29.0 | 88.4 / 82.0 | 37.8 / 24.0 | 39.6 | 88.0 | 37.3 |
| Row-column scan | 19.1 / 12.0 | 77.9 / 72.5 | 18.1 / 14.0 | 19.1 | 77.7 | 18.8 |
| Scan tree, page cues only | 6.5 / 6.0 | 72.8 / 66.0 | 10.7 / 9.0 | 10.2 | 72.7 | 11.8 |
| Scan tree, MindAct ranker (full goal) | 5.3 / 5.0 | 72.9 / 66.0 | 10.7 / 9.0 | 9.4 | 72.8 | 11.8 |
| Halfnod tree, no goal | 5.8 / 5.0 | 73.0 / 68.0 | 10.7 / 10.0 | 9.8 | 72.8 | 11.8 |
| Halfnod deck, no goal | 7.7 / 9.0 | 75.0 / 70.5 | 12.4 / 12.0 | 11.1 | 74.8 | 13.4 |
| Halfnod gated deck, no goal | 6.4 / 6.0 | 74.4 / 69.0 | 11.7 / 11.0 | 10.2 | 74.3 | 12.7 |
| Halfnod tree, picked goal | 6.5 / 6.0 | 73.9 / 68.0 | 11.5 / 11.0 | 10.3 | 73.7 | 12.6 |
| Halfnod deck, picked goal | 8.5 / 10.0 | 76.1 / 71.0 | 13.6 / 13.5 | 11.7 | 75.9 | 14.5 |
| Halfnod gated deck, picked goal | 7.3 / 7.0 | 75.5 / 70.0 | 12.8 / 12.5 | 10.8 | 75.4 | 13.7 |
| Halfnod tree, short goal, typed | 4.1 / 3.0 | 27.0 / 24.5 | 6.0 / 4.0 | 8.6 | 27.7 | 7.3 |
| Halfnod deck, short goal, typed | 4.4 / 2.0 | 28.2 / 27.0 | 5.1 / 2.0 | 8.8 | 28.8 | 6.5 |
| Halfnod gated deck, short goal, typed | 4.5 / 4.0 | 27.7 / 27.5 | 5.0 / 2.0 | 8.9 | 28.3 | 6.4 |
| Halfnod tree, short goal, dictated | 4.1 / 3.0 | 27.0 / 24.5 | 6.0 / 4.0 | 8.6 | 27.7 | 7.3 |
| Halfnod deck, short goal, dictated | 4.4 / 2.0 | 28.2 / 27.0 | 5.1 / 2.0 | 8.8 | 28.8 | 6.5 |
| Halfnod gated deck, short goal, dictated | 4.5 / 4.0 | 27.7 / 27.5 | 5.0 / 2.0 | 8.9 | 28.3 | 6.4 |
| Halfnod tree, full goal (upper bound) | 4.0 / 3.0 | 16.8 / 4.0 | 6.7 / 4.0 | 8.5 | 17.6 | 8.0 |
| Halfnod deck, full goal (upper bound) | 4.2 / 2.0 | 17.4 / 3.0 | 5.9 / 2.0 | 8.7 | 18.2 | 7.2 |
| Halfnod gated deck, full goal (upper bound) | 4.3 / 3.0 | 17.0 / 3.0 | 5.8 / 2.0 | 8.7 | 17.8 | 7.2 |

### test_website: deck hits (deck of 3)

| Deck | Reachable clicks | Position 1 | Position 2 | Position 3 | In deck | Done by a macro | Something else | TYPE value-card hits | SELECT value-card hits | Steps done by macros |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Halfnod deck, no goal | 577 | 21.5% | 6.4% | 5.5% | 33.5% | 0.0% | 66.5% | 1 | 9 | 0 |
| Halfnod deck, picked goal | 577 | 16.8% | 4.9% | 5.0% | 26.7% | 0.0% | 73.3% | 1 | 6 | 0 |
| Halfnod deck, short goal, typed | 577 | 43.5% | 10.8% | 8.3% | 62.6% | 3.3% | 34.1% | 37 | 38 | 20 |
| Halfnod deck, short goal, dictated | 577 | 43.5% | 10.8% | 8.3% | 62.6% | 3.3% | 34.1% | 37 | 38 | 20 |
| Halfnod deck, full goal (upper bound) | 577 | 44.4% | 10.9% | 7.8% | 63.1% | 3.5% | 33.5% | 51 | 33 | 21 |

### test_website: gated deck

| Gated deck | Reachable steps (not done by a macro) | Deck shown | Cards when shown, mean | Resolved by a card or macro when shown |
| :-- | --: | --: | --: | --: |
| Halfnod gated deck, no goal | 763 | 35.1% | 1.47 | 5.6% |
| Halfnod gated deck, picked goal | 763 | 54.3% | 1.41 | 7.2% |
| Halfnod gated deck, short goal, typed | 745 | 58.4% | 1.64 | 44.1% |
| Halfnod gated deck, short goal, dictated | 745 | 58.4% | 1.64 | 44.1% |
| Halfnod gated deck, full goal (upper bound) | 744 | 55.6% | 1.60 | 49.5% |

### test_task: steps per task by UI and goal regime

Row-column scan: 183.0 steps per task; scan tree on page cues only: 127.6. Cells: mean steps per task (all steps, goal entry included) and, in brackets, row-column steps over method steps (ratio of means).

| UI | no goal | picked goal | short goal, typed | short goal, dictated | full goal (upper bound) |
| :-- | --: | --: | --: | --: | --: |
| Halfnod tree | 125.2 (1.46×) | 131.9 (1.39×) | 322.7 (0.57×) | 78.5 (2.33×) | 68.3 (2.68×) |
| Halfnod deck | 136.9 (1.34×) | 143.9 (1.27×) | 326.3 (0.56×) | 82.1 (2.23×) | 70.9 (2.58×) |
| Halfnod gated deck | 130.1 (1.41×) | 136.9 (1.34×) | 325.5 (0.56×) | 81.4 (2.25×) | 70.5 (2.60×) |
| Halfnod gated deck, value cards gated too (ablation, τ = 0.50) | 125.2 (1.46×) | 133.5 (1.37×) | 322.7 (0.57×) | 78.5 (2.33×) | 67.9 (2.70×) |

### test_task: all methods

| Method | Steps per task, mean / median | Reachable steps only, mean | Seconds per task at 1.0 s | Noisy steps per task (e=0.15) | Presses per task | vs row-column: ratio of means / mean of ratios |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 349.8 / 243.0 | 320.8 | 349.8 | 509.0 | 28.7 | 0.52× / 0.61× |
| Row-column scan | 183.0 / 158.0 | 153.9 | 183.0 | 295.3 | 35.1 | 1.00× / 1.00× |
| Scan tree, page cues only | 127.6 / 113.0 | 98.5 | 127.6 | 203.6 | 38.8 | 1.43× / 1.54× |
| Scan tree, MindAct ranker (full goal) | 121.3 / 111.0 | 92.3 | 121.3 | 193.2 | 38.7 | 1.51× / 1.82× |
| Halfnod tree, no goal | 125.2 / 112.0 | 96.1 | 125.2 | 196.0 | 35.5 | 1.46× / 1.60× |
| Halfnod deck, no goal | 136.9 / 123.0 | 107.8 | 136.9 | 228.1 | 37.8 | 1.34× / 1.36× |
| Halfnod gated deck, no goal | 130.1 / 119.0 | 101.0 | 130.1 | 208.8 | 37.5 | 1.41× / 1.52× |
| Halfnod tree, picked goal | 131.9 / 110.0 | 102.8 | 131.9 | 210.0 | 39.4 | 1.39× / 1.45× |
| Halfnod deck, picked goal | 143.9 / 125.0 | 114.8 | 143.9 | 245.0 | 42.4 | 1.27× / 1.27× |
| Halfnod gated deck, picked goal | 136.9 / 118.0 | 107.8 | 136.9 | 226.2 | 42.1 | 1.34× / 1.37× |
| Halfnod tree, short goal, typed | 322.7 / 281.0 | 293.6 | 322.7 | 485.2 | 89.2 | 0.57× / 0.54× |
| Halfnod deck, short goal, typed | 326.3 / 285.0 | 297.2 | 326.3 | 497.6 | 89.1 | 0.56× / 0.53× |
| Halfnod gated deck, short goal, typed | 325.5 / 287.0 | 296.4 | 325.5 | 494.2 | 90.1 | 0.56× / 0.53× |
| Halfnod tree, short goal, dictated | 78.5 / 57.0 | 49.4 | 78.5 | 121.4 | 23.2 | 2.33× / 3.14× |
| Halfnod deck, short goal, dictated | 82.1 / 60.0 | 53.0 | 82.1 | 133.8 | 23.1 | 2.23× / 3.73× |
| Halfnod gated deck, short goal, dictated | 81.4 / 64.0 | 52.3 | 81.4 | 130.4 | 24.1 | 2.25× / 3.43× |
| Halfnod tree, full goal (upper bound) | 68.3 / 49.0 | 39.3 | 68.3 | 106.4 | 18.8 | 2.68× / 3.75× |
| Halfnod deck, full goal (upper bound) | 70.9 / 51.0 | 41.9 | 70.9 | 116.6 | 18.3 | 2.58× / 4.62× |
| Halfnod gated deck, full goal (upper bound) | 70.5 / 51.0 | 41.4 | 70.5 | 114.1 | 19.6 | 2.60× / 4.39× |

The 10 iteration 1 methods, recomputed in this run, match iteration 1's `test_task.json` exactly (mean steps per task, all and reachable).

### test_task: change against iteration 1

| Method (iteration 2) | Steps per task | Compared with (iteration 1) | Its steps per task | Change in steps | Iteration 1 steps over iteration 2 steps | Noisy steps (e=0.15) | Its noisy steps |
| :-- | --: | :-- | --: | --: | --: | --: | --: |
| Halfnod gated deck, no goal | 130.1 | Halfnod deck, no goal | 136.9 | −6.8 | 1.05× | 208.8 | 228.1 |
| Halfnod gated deck, no goal | 130.1 | Halfnod tree, no goal | 125.2 | +4.9 | 0.96× | 208.8 | 196.0 |
| Halfnod gated deck, picked goal | 136.9 | Halfnod deck, picked goal | 143.9 | −7.0 | 1.05× | 226.2 | 245.0 |
| Halfnod gated deck, picked goal | 136.9 | Halfnod tree, picked goal | 131.9 | +4.9 | 0.96× | 226.2 | 210.0 |
| Halfnod gated deck, full goal (upper bound) | 70.5 | Halfnod deck, full goal (upper bound) | 70.9 | −0.5 | 1.01× | 114.1 | 116.6 |
| Halfnod gated deck, full goal (upper bound) | 70.5 | Halfnod tree, full goal (upper bound) | 68.3 | +2.1 | 0.97× | 114.1 | 106.4 |
| Halfnod tree, short goal, typed | 322.7 | Halfnod tree, no goal | 125.2 | +197.5 | 0.39× | 485.2 | 196.0 |
| Halfnod tree, short goal, typed | 322.7 | Halfnod tree, picked goal | 131.9 | +190.8 | 0.41× | 485.2 | 210.0 |
| Halfnod gated deck, short goal, typed | 325.5 | Halfnod tree, no goal | 125.2 | +200.3 | 0.38× | 494.2 | 196.0 |
| Halfnod tree, short goal, dictated | 78.5 | Halfnod tree, no goal | 125.2 | −46.7 | 1.59× | 121.4 | 196.0 |
| Halfnod tree, short goal, dictated | 78.5 | Halfnod tree, picked goal | 131.9 | −53.4 | 1.68× | 121.4 | 210.0 |
| Halfnod gated deck, short goal, dictated | 81.4 | Halfnod tree, no goal | 125.2 | −43.9 | 1.54× | 130.4 | 196.0 |
| Halfnod gated deck, short goal, dictated | 81.4 | Halfnod tree, full goal (upper bound) | 68.3 | +13.0 | 0.84× | 130.4 | 106.4 |

### test_task: where the steps go

Mean steps per task. Goal entry is paid once per task; TYPE and SELECT steps include reaching the field, with the entry itself in brackets.

| Method | Goal entry | CLICK steps | TYPE steps (typing the value) | SELECT steps (choosing the option) | Total | Unreachable-step charges (inside the op columns) |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 0.0 | 224.7 | 112.3 (60.0) | 12.8 (2.4) | 349.8 | 29.1 |
| Row-column scan | 0.0 | 104.5 | 71.3 (60.0) | 7.1 (2.4) | 183.0 | 29.1 |
| Scan tree, page cues only | 0.0 | 59.0 | 64.1 (60.0) | 4.4 (2.4) | 127.6 | 29.1 |
| Scan tree, MindAct ranker (full goal) | 0.0 | 52.8 | 64.0 (60.0) | 4.5 (2.4) | 121.3 | 29.1 |
| Halfnod tree, no goal | 0.0 | 55.6 | 64.9 (61.4) | 4.7 (2.8) | 125.2 | 29.1 |
| Halfnod deck, no goal | 0.0 | 64.7 | 66.8 (61.4) | 5.4 (2.8) | 136.9 | 29.1 |
| Halfnod gated deck, no goal | 0.0 | 58.8 | 66.2 (61.4) | 5.1 (2.8) | 130.1 | 29.1 |
| Halfnod tree, picked goal | 2.4 | 59.3 | 65.3 (61.1) | 4.9 (2.7) | 131.9 | 29.1 |
| Halfnod deck, picked goal | 2.4 | 69.0 | 67.0 (61.1) | 5.5 (2.7) | 143.9 | 29.1 |
| Halfnod gated deck, picked goal | 2.4 | 63.1 | 66.2 (61.1) | 5.1 (2.7) | 136.9 | 29.1 |
| Halfnod tree, short goal, typed | 246.2 | 48.3 | 24.8 (21.9) | 3.5 (2.0) | 322.7 | 29.1 |
| Halfnod deck, short goal, typed | 246.2 | 51.6 | 25.2 (21.4) | 3.3 (1.8) | 326.3 | 29.1 |
| Halfnod gated deck, short goal, typed | 246.2 | 51.1 | 24.9 (21.4) | 3.4 (1.8) | 325.5 | 29.1 |
| Halfnod tree, short goal, dictated | 2.0 | 48.3 | 24.8 (21.9) | 3.5 (2.0) | 78.5 | 29.1 |
| Halfnod deck, short goal, dictated | 2.0 | 51.6 | 25.2 (21.4) | 3.3 (1.8) | 82.1 | 29.1 |
| Halfnod gated deck, short goal, dictated | 2.0 | 51.1 | 24.9 (21.4) | 3.4 (1.8) | 81.4 | 29.1 |
| Halfnod tree, full goal (upper bound) | 0.0 | 48.3 | 16.6 (13.7) | 3.5 (2.0) | 68.3 | 29.1 |
| Halfnod deck, full goal (upper bound) | 0.0 | 51.0 | 16.7 (13.2) | 3.3 (1.8) | 70.9 | 29.1 |
| Halfnod gated deck, full goal (upper bound) | 0.0 | 50.6 | 16.4 (13.2) | 3.5 (1.8) | 70.5 | 29.1 |

### test_task: steps per action (reachable steps, mean / median; then mean over all steps)

| Method | CLICK (n=908) | TYPE (n=156) | SELECT (n=57) | CLICK, all (n=1122) | TYPE, all (n=158) | SELECT, all (n=59) |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 38.4 / 26.0 | 126.5 / 83.5 | 38.1 / 35.0 | 35.4 | 125.9 | 38.4 |
| Row-column scan | 15.0 / 11.0 | 79.9 / 73.0 | 20.5 / 21.0 | 16.5 | 79.9 | 21.4 |
| Scan tree, page cues only | 6.1 / 6.0 | 71.8 / 65.5 | 12.1 / 10.0 | 9.3 | 71.9 | 13.2 |
| Scan tree, MindAct ranker (full goal) | 4.9 / 5.0 | 71.6 / 65.0 | 12.3 / 11.0 | 8.3 | 71.7 | 13.5 |
| Halfnod tree, no goal | 5.4 / 5.0 | 72.7 / 68.0 | 13.0 / 12.0 | 8.8 | 72.8 | 14.1 |
| Halfnod deck, no goal | 7.2 / 8.0 | 74.8 / 69.5 | 15.1 / 15.0 | 10.2 | 74.9 | 16.1 |
| Halfnod gated deck, no goal | 6.1 / 6.0 | 74.1 / 69.0 | 14.2 / 14.0 | 9.3 | 74.2 | 15.3 |
| Halfnod tree, picked goal | 6.2 / 6.0 | 73.0 / 67.0 | 13.7 / 13.0 | 9.4 | 73.1 | 14.8 |
| Halfnod deck, picked goal | 8.1 / 9.0 | 75.0 / 69.5 | 15.3 / 15.0 | 10.9 | 75.1 | 16.4 |
| Halfnod gated deck, picked goal | 6.9 / 7.0 | 74.1 / 68.0 | 14.3 / 14.0 | 10.0 | 74.2 | 15.4 |
| Halfnod tree, short goal, typed | 4.0 / 3.0 | 27.1 / 5.0 | 9.2 / 6.0 | 7.6 | 27.7 | 10.5 |
| Halfnod deck, short goal, typed | 4.7 / 2.0 | 27.5 / 3.0 | 8.6 / 6.0 | 8.1 | 28.2 | 9.9 |
| Halfnod gated deck, short goal, typed | 4.6 / 4.0 | 27.2 / 3.0 | 9.0 / 6.0 | 8.1 | 27.9 | 10.3 |
| Halfnod tree, short goal, dictated | 4.0 / 3.0 | 27.1 / 5.0 | 9.2 / 6.0 | 7.6 | 27.7 | 10.5 |
| Halfnod deck, short goal, dictated | 4.7 / 2.0 | 27.5 / 3.0 | 8.6 / 6.0 | 8.1 | 28.2 | 9.9 |
| Halfnod gated deck, short goal, dictated | 4.6 / 4.0 | 27.2 / 3.0 | 9.0 / 6.0 | 8.1 | 27.9 | 10.3 |
| Halfnod tree, full goal (upper bound) | 4.0 / 3.0 | 17.8 / 4.0 | 9.1 / 5.0 | 7.6 | 18.6 | 10.4 |
| Halfnod deck, full goal (upper bound) | 4.5 / 2.0 | 17.9 / 2.0 | 8.6 / 4.0 | 8.0 | 18.7 | 9.9 |
| Halfnod gated deck, full goal (upper bound) | 4.5 / 4.0 | 17.6 / 2.0 | 9.2 / 7.0 | 8.0 | 18.4 | 10.4 |

### test_task: deck hits (deck of 3)

| Deck | Reachable clicks | Position 1 | Position 2 | Position 3 | In deck | Done by a macro | Something else | TYPE value-card hits | SELECT value-card hits | Steps done by macros |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Halfnod deck, no goal | 908 | 19.6% | 7.8% | 7.9% | 35.4% | 0.1% | 64.5% | 4 | 2 | 1 |
| Halfnod deck, picked goal | 908 | 16.4% | 6.6% | 6.4% | 29.4% | 0.1% | 70.5% | 1 | 4 | 1 |
| Halfnod deck, short goal, typed | 908 | 38.2% | 11.9% | 6.9% | 57.0% | 3.2% | 39.8% | 57 | 21 | 38 |
| Halfnod deck, short goal, dictated | 908 | 38.2% | 11.9% | 6.9% | 57.0% | 3.2% | 39.8% | 57 | 21 | 38 |
| Halfnod deck, full goal (upper bound) | 908 | 39.0% | 10.3% | 8.9% | 58.3% | 4.1% | 37.7% | 63 | 18 | 46 |

### test_task: gated deck

| Gated deck | Reachable steps (not done by a macro) | Deck shown | Cards when shown, mean | Resolved by a card or macro when shown |
| :-- | --: | --: | --: | --: |
| Halfnod gated deck, no goal | 1121 | 33.3% | 1.46 | 2.9% |
| Halfnod gated deck, picked goal | 1120 | 49.8% | 1.31 | 11.5% |
| Halfnod gated deck, short goal, typed | 1092 | 58.6% | 1.63 | 43.0% |
| Halfnod gated deck, short goal, dictated | 1092 | 58.6% | 1.63 | 43.0% |
| Halfnod gated deck, full goal (upper bound) | 1085 | 60.6% | 1.54 | 46.1% |

### Short goal entry

| Split | Tasks | Short goal characters, mean / median | Short goal words, mean / median | Task text characters / words, mean | Typed with completions: steps, mean / median | Typed: presses, mean | Typed without completions: steps, mean / median | Dictated: steps, mean / median | Completion vocabulary (train task words) |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| test_website | 142 | 61.5 / 55.5 | 10.2 / 9.0 | 81.6 / 15.1 | 265.3 / 241.5 | 72.7 | 325.9 / 303.5 | 2.0 / 2.0 | 2838 |
| test_task | 177 | 58.6 / 50.0 | 9.6 / 9.0 | 79.7 / 14.8 | 246.2 / 215.0 | 68.0 | 312.3 / 266.0 | 2.0 / 2.0 | 2838 |

### Gated deck: τ

Mean steps per task of the gated deck at each τ. Only the tuning column chose τ; the other columns show how much the choice matters.

| Value cards | τ | test_website, full goal (upper bound) | test_website, short goal, dictated | test_website, no goal | test_task, full goal (upper bound) (tuning) | test_task, short goal, dictated | test_task, no goal |
| :-- | :-- | --: | --: | --: | --: | --: | --: |
| value cards always shown | 0.20 | 69.3 | 80.5 | 128.2 | 70.7 | 81.8 | 130.1 |
| value cards always shown | 0.30 | 69.2 | 80.4 | 128.4 | 70.5 | 81.5 | 129.9 |
| value cards always shown | 0.40 | 69.3 | 80.6 | 128.6 | 70.5 | 81.2 | 130.1 |
| value cards always shown | 0.50 (used) | 69.6 | 80.9 | 128.6 | 70.5 | 81.4 | 130.1 |
| value cards always shown | 0.60 | 69.8 | 81.2 | 128.6 | 70.9 | 81.7 | 130.1 |
| value cards gated too (ablation) | 0.20 | 69.4 | 80.3 | 126.1 | 70.1 | 81.3 | 126.8 |
| value cards gated too (ablation) | 0.30 | 68.8 | 79.9 | 125.0 | 69.2 | 80.3 | 125.3 |
| value cards gated too (ablation) | 0.40 | 68.4 | 79.6 | 124.6 | 68.3 | 79.2 | 125.3 |
| value cards gated too (ablation) | 0.50 (used) | 68.3 | 79.2 | 124.5 | 67.9 | 78.5 | 125.2 |
| value cards gated too (ablation) | 0.60 | 68.4 | 79.1 | 124.4 | 68.1 | 78.4 | 125.2 |

### Iteration 2: model calls and cost

| Split | Call | Count | Parse ok | Statuses | Median latency | Cost |
| :-- | --: | --: | --: | --: | --: | --: |
| test_website | goals | 142 | 100.0% | ok 142 | 1128 ms | $0.0132 |
| test_website | nogoal | 793 | 99.9% | ok 792, error 1 | 1240 ms | $0.1331 |
| test_website | pickgoal | 793 | 99.6% | ok 790, error 2, malformed 1 | 1199 ms | $0.1266 |
| test_website | saygoal | 793 | 99.5% | ok 789, error 4 | 1317 ms | $0.1317 |
| test_website | fullgoal | 793 | 99.5% | ok 789, error 4 | 1187 ms | $0.1313 |
| test_task | goals | 177 | 100.0% | ok 177 | 1087 ms | $0.0170 |
| test_task | nogoal | 1121 | 99.9% | ok 1120, malformed 1 | 1280 ms | $0.1942 |
| test_task | pickgoal | 1121 | 100.0% | ok 1121 | 1216 ms | $0.1866 |
| test_task | saygoal | 1121 | 98.9% | ok 1109, error 11, malformed 1 | 1270 ms | $0.1915 |
| test_task | fullgoal | 1121 | 99.8% | ok 1119, error 1, malformed 1 | 1214 ms | $0.1932 |

| Split | Model | All calls at list price | Paid for this split | Paid runs | Balance before the first paid run | Balance after the last paid run | New / cached calls in the run that wrote the file | Paid by all runs in iteration 2 | Cap for iteration 2 |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| test_website | openai-gpt-6-luna | $0.5359 | $0.1540 | 1 | $45.2868 | $45.1328 | 789 / 2441 | $0.3805 | $1.50 |
| test_task | openai-gpt-6-luna | $0.7825 | $0.2265 | 1 | $45.5133 | $45.2868 | 0 / 4607 | $0.2265 | $1.50 |

### Iteration 2: playground tasks (test_website, steps per task)

| Website | Task | Steps | Unreachable | Row-column | Typing the short goal | Tree, short goal typed | Gated, short goal dictated | Gated, full goal |
| :-- | :-- | --: | --: | --: | --: | --: | --: | --: |
| tiktok.music | What are the romantic reggae musics from BCD Studio that can be used in tik tok series in andorra | 7 | 1 | 289.0 | 318.0 | 401.0 | 88.0 | 58.0 |
| recreation.gov | Check permit availability for a group of 4 in Brooks Camp, Katmai National Park on May 22 | 8 | 0 | 264.0 | 326.0 | 501.0 | 181.0 | 147.0 |
| shopping.google | Find the cheapest snow colored Google Pixel 7 with 128gb storage that can be bought on google | 7 | 1 | 292.0 | 315.0 | 443.0 | 132.0 | 83.0 |
| tripadvisor | Find Italian restaurants in New York City near Central Park. | 7 | 1 | 309.0 | 157.0 | 272.0 | 124.0 | 128.0 |
| trip | Browse nonstop flights from London to New York City from Jun 1st to July 15th. | 7 | 4 | 169.0 | 234.0 | 274.0 | 41.0 | 39.0 |
| tiktok.music | Use a tense music from BCD Studio in tik tok video editor | 6 | 1 | 280.0 | 258.0 | 337.0 | 81.0 | 55.0 |
| recreation.gov | Find parks In Arizona. | 5 | 0 | 150.0 | 91.0 | 141.0 | 59.0 | 54.0 |
| shopping.google | Create a list of drip coffee makers that are on sale and within $25-60 and have a black finish. | 7 | 0 | 227.0 | 339.0 | 437.0 | 109.0 | 103.0 |
| tripadvisor | Reserve a table at highly rated restaurant in Paris for 2. | 7 | 0 | 121.0 | 165.0 | 195.0 | 34.0 | 36.0 |
| trip | Search for hotels in Tokyo for the weekend of May 19th that offer free breakfast and airport shuttle service. | 8 | 7 | 107.0 | 254.0 | 317.0 | 63.0 | 61.0 |
| tiktok.music | Get keyword insights related to games. | 4 | 2 | 98.0 | 183.0 | 234.0 | 50.0 | 48.0 |
| recreation.gov | Check permit availability for Bryce Canyon National Park. | 5 | 0 | 169.0 | 180.0 | 196.0 | 19.0 | 14.0 |
| shopping.google | Search for running shoes for men and filter the results to show only those that are available in size 11. | 4 | 0 | 140.0 | 175.0 | 216.0 | 48.0 | 48.0 |
| tripadvisor | Find a list of restaurants in Big Sur, CA with outdoor seating | 4 | 0 | 114.0 | 184.0 | 259.0 | 83.0 | 50.0 |
| trip | Find hotels with breakfast included in las vegas for 3 adults to stay in two rooms from April 10 to april 23 | 8 | 7 | 124.0 | 331.0 | 393.0 | 62.0 | 60.0 |
| tiktok.music | Search for an electronic song that has the word dance on its name for tik tok commercial use, it has to be over 60 seconds | 6 | 1 | 313.0 | 389.0 | 506.0 | 123.0 | 112.0 |
| recreation.gov | Find a day use park that offers horseback riding near Nashville. | 6 | 0 | 151.0 | 273.0 | 316.0 | 51.0 | 31.0 |
| shopping.google | Search for smart TVs with a screen size of 55 to 65 inches and filter the results to show only those that have a LED display. | 5 | 0 | 152.0 | 277.0 | 328.0 | 57.0 | 58.0 |
| tripadvisor | Book cheapest available tickets of Eiffel tower in Paris for 2 adults. | 6 | 0 | 138.0 | 202.0 | 248.0 | 50.0 | 53.0 |
| trip | What are the Nearby Attractions from the top rated park attraction in hong kong? | 8 | 5 | 81.0 | 243.0 | 317.0 | 81.0 | 80.0 |

## Iteration 1

- `test_website.json`: model `openai-gpt-6-luna`, code `e2bcf62`, run 2026-12-11T07:42:31.548Z
- `test_task.json`: model `openai-gpt-6-luna`, code `e2bcf62`, run 2026-12-11T07:42:46.380Z

The full-goal rows are an upper bound: the task text is given for free, as if the goal were set by voice or by a helper.

### test_website: steps per task

| Method | Steps per task, mean / median | Reachable steps only, mean | Seconds per task at 1.0 s | Noisy steps per task (e=0.15) | Presses per task | vs row-column: ratio of means / mean of ratios |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 324.1 / 264.5 | 289.0 | 324.1 | 478.6 | 29.5 | 0.57× / 0.64× |
| Row-column scan | 186.3 / 160.0 | 151.2 | 186.3 | 320.1 | 34.9 | 1.00× / 1.00× |
| Scan tree, page cues only | 127.1 / 113.0 | 91.9 | 127.1 | 202.4 | 38.0 | 1.47× / 1.63× |
| Scan tree, MindAct ranker (full goal) | 122.3 / 110.5 | 87.1 | 122.3 | 196.8 | 38.7 | 1.52× / 1.89× |
| Halfnod tree, no goal | 124.4 / 115.5 | 89.3 | 124.4 | 194.7 | 34.3 | 1.50× / 1.67× |
| Halfnod tree, picked goal | 131.0 / 116.0 | 95.8 | 131.0 | 207.0 | 38.5 | 1.42× / 1.51× |
| Halfnod tree, full goal (upper bound) | 68.5 / 56.5 | 33.3 | 68.5 | 106.7 | 18.1 | 2.72× / 3.88× |
| Halfnod deck, no goal | 134.6 / 124.5 | 99.5 | 134.6 | 222.9 | 36.2 | 1.38× / 1.46× |
| Halfnod deck, picked goal | 141.9 / 128.0 | 106.7 | 141.9 | 238.1 | 41.1 | 1.31× / 1.35× |
| Halfnod deck, full goal (upper bound) | 69.7 / 57.0 | 34.5 | 69.7 | 112.6 | 17.2 | 2.67× / 4.94× |

#### test_website: steps per action (reachable steps, mean / median; then mean over all steps)

| Method | CLICK (n=577) | TYPE (n=118) | SELECT (n=68) | CLICK, all (n=827) | TYPE, all (n=120) | SELECT, all (n=72) |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 48.6 / 29.0 | 88.4 / 82.0 | 37.8 / 24.0 | 39.6 | 88.0 | 37.3 |
| Row-column scan | 19.1 / 12.0 | 77.9 / 72.5 | 18.1 / 14.0 | 19.1 | 77.7 | 18.8 |
| Scan tree, page cues only | 6.5 / 6.0 | 72.8 / 66.0 | 10.7 / 9.0 | 10.2 | 72.7 | 11.8 |
| Scan tree, MindAct ranker (full goal) | 5.3 / 5.0 | 72.9 / 66.0 | 10.7 / 9.0 | 9.4 | 72.8 | 11.8 |
| Halfnod tree, no goal | 5.8 / 5.0 | 73.0 / 68.0 | 10.7 / 10.0 | 9.8 | 72.8 | 11.8 |
| Halfnod tree, picked goal | 6.5 / 6.0 | 73.9 / 68.0 | 11.5 / 11.0 | 10.3 | 73.7 | 12.6 |
| Halfnod tree, full goal (upper bound) | 4.0 / 3.0 | 16.8 / 4.0 | 6.7 / 4.0 | 8.5 | 17.6 | 8.0 |
| Halfnod deck, no goal | 7.7 / 9.0 | 75.0 / 70.5 | 12.4 / 12.0 | 11.1 | 74.8 | 13.4 |
| Halfnod deck, picked goal | 8.5 / 10.0 | 76.1 / 71.0 | 13.6 / 13.5 | 11.7 | 75.9 | 14.5 |
| Halfnod deck, full goal (upper bound) | 4.2 / 2.0 | 17.4 / 3.0 | 5.9 / 2.0 | 8.7 | 18.2 | 7.2 |

#### test_website: mistimed presses and time

Expected steps when a press is mistimed with probability e and each mistake costs an undo of 2 steps plus a retry (per selection; text entry retries one character). Seconds are steps times the scan interval.

| Method | Steps (no errors) | Expected steps, e=0.05 | Expected steps, e=0.15 | Seconds at 0.52 s | Seconds at 1.0 s | Seconds at 1.5 s | Seconds at 1.0 s, e=0.15 |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| Linear item scan | 324.1 | 361.0 | 478.6 | 168.6 | 324.1 | 486.2 | 478.6 |
| Row-column scan | 186.3 | 216.4 | 320.1 | 96.9 | 186.3 | 279.5 | 320.1 |
| Scan tree, page cues only | 127.1 | 147.4 | 202.4 | 66.1 | 127.1 | 190.6 | 202.4 |
| Scan tree, MindAct ranker (full goal) | 122.3 | 142.3 | 196.8 | 63.6 | 122.3 | 183.4 | 196.8 |
| Halfnod tree, no goal | 124.4 | 143.5 | 194.7 | 64.7 | 124.4 | 186.6 | 194.7 |
| Halfnod tree, picked goal | 131.0 | 151.5 | 207.0 | 68.1 | 131.0 | 196.4 | 207.0 |
| Halfnod tree, full goal (upper bound) | 68.5 | 78.8 | 106.7 | 35.6 | 68.5 | 102.7 | 106.7 |
| Halfnod deck, no goal | 134.6 | 157.7 | 222.9 | 70.0 | 134.6 | 201.9 | 222.9 |
| Halfnod deck, picked goal | 141.9 | 166.9 | 238.1 | 73.8 | 141.9 | 212.8 | 238.1 |
| Halfnod deck, full goal (upper bound) | 69.7 | 81.0 | 112.6 | 36.2 | 69.7 | 104.5 | 112.6 |

#### test_website: deck hits (deck of 3)

| Deck | Reachable clicks | Position 1 | Position 2 | Position 3 | In deck | Done by a macro | Something else | TYPE value-card hits | SELECT value-card hits | Steps done by macros |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Halfnod deck, no goal | 577 | 21.5% | 6.4% | 5.5% | 33.5% | 0.0% | 66.5% | 1 | 9 | 0 |
| Halfnod deck, picked goal | 577 | 16.8% | 4.9% | 5.0% | 26.7% | 0.0% | 73.3% | 1 | 6 | 0 |
| Halfnod deck, full goal (upper bound) | 577 | 44.4% | 10.9% | 7.8% | 63.1% | 3.5% | 33.5% | 51 | 33 | 21 |

### test_task: steps per task

| Method | Steps per task, mean / median | Reachable steps only, mean | Seconds per task at 1.0 s | Noisy steps per task (e=0.15) | Presses per task | vs row-column: ratio of means / mean of ratios |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 349.8 / 243.0 | 320.8 | 349.8 | 509.0 | 28.7 | 0.52× / 0.61× |
| Row-column scan | 183.0 / 158.0 | 153.9 | 183.0 | 295.3 | 35.1 | 1.00× / 1.00× |
| Scan tree, page cues only | 127.6 / 113.0 | 98.5 | 127.6 | 203.6 | 38.8 | 1.43× / 1.54× |
| Scan tree, MindAct ranker (full goal) | 121.3 / 111.0 | 92.3 | 121.3 | 193.2 | 38.7 | 1.51× / 1.82× |
| Halfnod tree, no goal | 125.2 / 112.0 | 96.1 | 125.2 | 196.0 | 35.5 | 1.46× / 1.60× |
| Halfnod tree, picked goal | 131.9 / 110.0 | 102.8 | 131.9 | 210.0 | 39.4 | 1.39× / 1.45× |
| Halfnod tree, full goal (upper bound) | 68.3 / 49.0 | 39.3 | 68.3 | 106.4 | 18.8 | 2.68× / 3.75× |
| Halfnod deck, no goal | 136.9 / 123.0 | 107.8 | 136.9 | 228.1 | 37.8 | 1.34× / 1.36× |
| Halfnod deck, picked goal | 143.9 / 125.0 | 114.8 | 143.9 | 245.0 | 42.4 | 1.27× / 1.27× |
| Halfnod deck, full goal (upper bound) | 70.9 / 51.0 | 41.9 | 70.9 | 116.6 | 18.3 | 2.58× / 4.62× |

#### test_task: steps per action (reachable steps, mean / median; then mean over all steps)

| Method | CLICK (n=908) | TYPE (n=156) | SELECT (n=57) | CLICK, all (n=1122) | TYPE, all (n=158) | SELECT, all (n=59) |
| :-- | --: | --: | --: | --: | --: | --: |
| Linear item scan | 38.4 / 26.0 | 126.5 / 83.5 | 38.1 / 35.0 | 35.4 | 125.9 | 38.4 |
| Row-column scan | 15.0 / 11.0 | 79.9 / 73.0 | 20.5 / 21.0 | 16.5 | 79.9 | 21.4 |
| Scan tree, page cues only | 6.1 / 6.0 | 71.8 / 65.5 | 12.1 / 10.0 | 9.3 | 71.9 | 13.2 |
| Scan tree, MindAct ranker (full goal) | 4.9 / 5.0 | 71.6 / 65.0 | 12.3 / 11.0 | 8.3 | 71.7 | 13.5 |
| Halfnod tree, no goal | 5.4 / 5.0 | 72.7 / 68.0 | 13.0 / 12.0 | 8.8 | 72.8 | 14.1 |
| Halfnod tree, picked goal | 6.2 / 6.0 | 73.0 / 67.0 | 13.7 / 13.0 | 9.4 | 73.1 | 14.8 |
| Halfnod tree, full goal (upper bound) | 4.0 / 3.0 | 17.8 / 4.0 | 9.1 / 5.0 | 7.6 | 18.6 | 10.4 |
| Halfnod deck, no goal | 7.2 / 8.0 | 74.8 / 69.5 | 15.1 / 15.0 | 10.2 | 74.9 | 16.1 |
| Halfnod deck, picked goal | 8.1 / 9.0 | 75.0 / 69.5 | 15.3 / 15.0 | 10.9 | 75.1 | 16.4 |
| Halfnod deck, full goal (upper bound) | 4.5 / 2.0 | 17.9 / 2.0 | 8.6 / 4.0 | 8.0 | 18.7 | 9.9 |

#### test_task: mistimed presses and time

Expected steps when a press is mistimed with probability e and each mistake costs an undo of 2 steps plus a retry (per selection; text entry retries one character). Seconds are steps times the scan interval.

| Method | Steps (no errors) | Expected steps, e=0.05 | Expected steps, e=0.15 | Seconds at 0.52 s | Seconds at 1.0 s | Seconds at 1.5 s | Seconds at 1.0 s, e=0.15 |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| Linear item scan | 349.8 | 388.5 | 509.0 | 181.9 | 349.8 | 524.8 | 509.0 |
| Row-column scan | 183.0 | 211.0 | 295.3 | 95.1 | 183.0 | 274.4 | 295.3 |
| Scan tree, page cues only | 127.6 | 148.1 | 203.6 | 66.3 | 127.6 | 191.4 | 203.6 |
| Scan tree, MindAct ranker (full goal) | 121.3 | 140.8 | 193.2 | 63.1 | 121.3 | 182.0 | 193.2 |
| Halfnod tree, no goal | 125.2 | 144.4 | 196.0 | 65.1 | 125.2 | 187.8 | 196.0 |
| Halfnod tree, picked goal | 131.9 | 152.9 | 210.0 | 68.6 | 131.9 | 197.9 | 210.0 |
| Halfnod tree, full goal (upper bound) | 68.3 | 78.6 | 106.4 | 35.5 | 68.3 | 102.5 | 106.4 |
| Halfnod deck, no goal | 136.9 | 160.7 | 228.1 | 71.2 | 136.9 | 205.3 | 228.1 |
| Halfnod deck, picked goal | 143.9 | 170.0 | 245.0 | 74.8 | 143.9 | 215.8 | 245.0 |
| Halfnod deck, full goal (upper bound) | 70.9 | 82.8 | 116.6 | 36.9 | 70.9 | 106.4 | 116.6 |

#### test_task: deck hits (deck of 3)

| Deck | Reachable clicks | Position 1 | Position 2 | Position 3 | In deck | Done by a macro | Something else | TYPE value-card hits | SELECT value-card hits | Steps done by macros |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Halfnod deck, no goal | 908 | 19.6% | 7.8% | 7.9% | 35.4% | 0.1% | 64.5% | 4 | 2 | 1 |
| Halfnod deck, picked goal | 908 | 16.4% | 6.6% | 6.4% | 29.4% | 0.1% | 70.5% | 1 | 4 | 1 |
| Halfnod deck, full goal (upper bound) | 908 | 39.0% | 10.3% | 8.9% | 58.3% | 4.1% | 37.7% | 63 | 18 | 46 |

### Picked goal

At the first page of a task the model suggests six goals without seeing the task; the simulated user takes the suggestion with the highest token Jaccard to the task and pays its position in steps once.

| Split | Tasks | No usable suggestions | Mean position picked | Positions | Mean token Jaccard to task | Tasks with Jaccard 0 |
| :-- | --: | --: | --: | --: | --: | --: |
| test_website | 142 | 0 | 2.39 | 1: 65, 2: 24, 3: 20, 4: 12, 5: 8, 6: 13 | 0.09 | 35 |
| test_task | 177 | 0 | 2.40 | 1: 83, 2: 24, 3: 26, 4: 16, 5: 16, 6: 12 | 0.10 | 37 |

### Iteration 1: model calls and cost

| Split | Call | Count | Parse ok | Statuses | Median latency | Cost |
| :-- | --: | --: | --: | --: | --: | --: |
| test_website | goals | 142 | 100.0% | ok 142 | 1128 ms | $0.0132 |
| test_website | nogoal | 793 | 99.9% | ok 792, error 1 | 1240 ms | $0.1331 |
| test_website | pickgoal | 793 | 99.6% | ok 790, error 2, malformed 1 | 1199 ms | $0.1266 |
| test_website | fullgoal | 793 | 99.5% | ok 789, error 4 | 1187 ms | $0.1313 |
| test_task | goals | 177 | 100.0% | ok 177 | 1087 ms | $0.0170 |
| test_task | nogoal | 1121 | 99.9% | ok 1120, malformed 1 | 1280 ms | $0.1942 |
| test_task | pickgoal | 1121 | 100.0% | ok 1121 | 1216 ms | $0.1866 |
| test_task | fullgoal | 1121 | 99.8% | ok 1119, error 1, malformed 1 | 1214 ms | $0.1932 |

| Split | Model | All calls at list price | Paid for this split | Paid runs | Balance before the first paid run | Balance after the last paid run | New / cached calls in the run that wrote the file | Paid by all runs | Cap for all runs |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| test_website | openai-gpt-6-luna | $0.4042 | $0.4630 | 2 | $45.9764 | $45.5134 | 0 / 2441 | $1.1408 | $2.50 |
| test_task | openai-gpt-6-luna | $0.5910 | $0.6778 | 5 | $46.6527 | $45.9764 | 0 / 3497 | $1.1408 | $2.50 |

### Iteration 1: playground tasks (test_website, steps per task)

| Website | Task | Steps | Unreachable | Linear | Row-column | Deck, no goal | Deck, picked goal | Deck, full goal | Tree, full goal |
| :-- | :-- | --: | --: | --: | --: | --: | --: | --: | --: |
| tiktok.music | What are the romantic reggae musics from BCD Studio that can be used in tik tok series in andorra | 7 | 1 | 414.0 | 289.0 | 160.0 | 158.0 | 57.0 | 55.0 |
| recreation.gov | Check permit availability for a group of 4 in Brooks Camp, Katmai National Park on May 22 | 8 | 0 | 336.0 | 264.0 | 242.0 | 247.0 | 150.0 | 144.0 |
| shopping.google | Find the cheapest snow colored Google Pixel 7 with 128gb storage that can be bought on google | 7 | 1 | 683.0 | 292.0 | 154.0 | 207.0 | 86.0 | 81.0 |
| tripadvisor | Find Italian restaurants in New York City near Central Park. | 7 | 1 | 438.0 | 309.0 | 229.0 | 235.0 | 118.0 | 121.0 |
| trip | Browse nonstop flights from London to New York City from Jun 1st to July 15th. | 7 | 4 | 204.0 | 169.0 | 107.0 | 94.0 | 35.0 | 41.0 |
| tiktok.music | Use a tense music from BCD Studio in tik tok video editor | 6 | 1 | 402.0 | 280.0 | 156.0 | 142.0 | 55.0 | 55.0 |
| recreation.gov | Find parks In Arizona. | 5 | 0 | 302.0 | 150.0 | 76.0 | 98.0 | 62.0 | 48.0 |
| shopping.google | Create a list of drip coffee makers that are on sale and within $25-60 and have a black finish. | 7 | 0 | 452.0 | 227.0 | 136.0 | 174.0 | 105.0 | 97.0 |
| tripadvisor | Reserve a table at highly rated restaurant in Paris for 2. | 7 | 0 | 290.0 | 121.0 | 85.0 | 96.0 | 29.0 | 26.0 |
| trip | Search for hotels in Tokyo for the weekend of May 19th that offer free breakfast and airport shuttle service. | 8 | 7 | 120.0 | 107.0 | 114.0 | 114.0 | 61.0 | 63.0 |
| tiktok.music | Get keyword insights related to games. | 4 | 2 | 111.0 | 98.0 | 101.0 | 104.0 | 48.0 | 51.0 |
| recreation.gov | Check permit availability for Bryce Canyon National Park. | 5 | 0 | 205.0 | 169.0 | 120.0 | 165.0 | 13.0 | 16.0 |
| shopping.google | Search for running shoes for men and filter the results to show only those that are available in size 11. | 4 | 0 | 261.0 | 140.0 | 124.0 | 113.0 | 46.0 | 43.0 |
| tripadvisor | Find a list of restaurants in Big Sur, CA with outdoor seating | 4 | 0 | 191.0 | 114.0 | 125.0 | 98.0 | 40.0 | 44.0 |
| trip | Find hotels with breakfast included in las vegas for 3 adults to stay in two rooms from April 10 to april 23 | 8 | 7 | 137.0 | 124.0 | 94.0 | 131.0 | 61.0 | 62.0 |
| tiktok.music | Search for an electronic song that has the word dance on its name for tik tok commercial use, it has to be over 60 seconds | 6 | 1 | 433.0 | 313.0 | 191.0 | 172.0 | 109.0 | 112.0 |
| recreation.gov | Find a day use park that offers horseback riding near Nashville. | 6 | 0 | 262.0 | 151.0 | 117.0 | 110.0 | 36.0 | 27.0 |
| shopping.google | Search for smart TVs with a screen size of 55 to 65 inches and filter the results to show only those that have a LED display. | 5 | 0 | 379.0 | 152.0 | 79.0 | 104.0 | 58.0 | 54.0 |
| tripadvisor | Book cheapest available tickets of Eiffel tower in Paris for 2 adults. | 6 | 0 | 261.0 | 138.0 | 109.0 | 121.0 | 57.0 | 49.0 |
| trip | What are the Nearby Attractions from the top rated park attraction in hong kong? | 8 | 5 | 104.0 | 81.0 | 82.0 | 80.0 | 76.0 | 74.0 |

## Unreachable steps

| Split | Tasks | Steps | Reachable | Unreachable | Target outside filter | No target | Zero-size target | Target missing | Unreachable CLICK / TYPE / SELECT | Tasks with one or more |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| test_website | 142 | 1019 | 763 | 256 (25.1%) | 212 | 44 | 0 | 0 | 250 / 2 / 4 | 89 |
| test_task | 177 | 1339 | 1121 | 218 (16.3%) | 135 | 82 | 1 | 0 | 214 / 2 / 2 | 95 |

## Methods

- **Linear item scan**: elements in reading order, page by page, with a "next page" item after each viewport page (Switch Control item mode).
- **Row-column scan**: rows, then items in the chosen row, page by page (the usual AAC default).
- **Scan tree, page cues only**: the optimal contiguous scan tree over a goal-free feature ranker.
- **Scan tree, MindAct ranker**: the same tree over MindAct (DeBERTa) candidate scores, normalised over the candidates. MindAct reads the task text, so compare it with the full-goal rows.
- **Halfnod tree**: the optimal scan tree over the feature ranker blended with the language model ranking.
- **Halfnod deck**: the 3 most likely actions first (a card with a value types or chooses it in one press; a macro can finish the next steps), then "Something else" and the optimal tree over the rest.
- **Halfnod gated deck** (iteration 2): the deck with only the cards that clear τ (value cards always); no deck at all when none does.
- Text entry: baselines use a row-column keyboard. Halfnod offers value chips first (the model's values, then value-like parts of the goal), then a keyboard with word completion from the goal (or from the page without a goal).
- Selects: baselines scan the options; the option position is estimated from the select's text, which lists its options. Halfnod offers chips that are visible options first.
- Regimes: no goal (the model sees only the page and previous actions), picked goal (one of six suggestions, chosen once), short goal typed or dictated (iteration 2), full goal (upper bound).
