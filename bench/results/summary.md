# Halfnod benchmark results

Single-switch scan steps (one step is one scan interval, about one second) to complete Multimodal-Mind2Web tasks, with standard scanning and with Halfnod. Every number below is read from the JSON files in this folder.

- `test_website.json`: model `openai-gpt-6-luna`, code `e2bcf62`, run 2026-12-11T07:42:31.548Z
- `test_task.json`: model `openai-gpt-6-luna`, code `e2bcf62`, run 2026-12-11T07:42:46.380Z

All methods scan the same candidates: elements that pass the interactive filter and have a non-empty box. Steps whose target is not a candidate are charged the same for every method (a row-column scan to the last candidate of the target's page, plus the text entry) and are counted in "all steps"; "reachable" leaves them out. The full-goal rows are an upper bound: the task text is given for free, as if the goal were set by voice or by a helper.

## test_website: steps per task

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

### test_website: steps per action (reachable steps, mean / median; then mean over all steps)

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

### test_website: mistimed presses and time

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

### test_website: deck hits (deck of 3)

| Deck | Reachable clicks | Position 1 | Position 2 | Position 3 | In deck | Done by a macro | Something else | TYPE value-card hits | SELECT value-card hits | Steps done by macros |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Halfnod deck, no goal | 577 | 21.5% | 6.4% | 5.5% | 33.5% | 0.0% | 66.5% | 1 | 9 | 0 |
| Halfnod deck, picked goal | 577 | 16.8% | 4.9% | 5.0% | 26.7% | 0.0% | 73.3% | 1 | 6 | 0 |
| Halfnod deck, full goal (upper bound) | 577 | 44.4% | 10.9% | 7.8% | 63.1% | 3.5% | 33.5% | 51 | 33 | 21 |

## test_task: steps per task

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

### test_task: steps per action (reachable steps, mean / median; then mean over all steps)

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

### test_task: mistimed presses and time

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

### test_task: deck hits (deck of 3)

| Deck | Reachable clicks | Position 1 | Position 2 | Position 3 | In deck | Done by a macro | Something else | TYPE value-card hits | SELECT value-card hits | Steps done by macros |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Halfnod deck, no goal | 908 | 19.6% | 7.8% | 7.9% | 35.4% | 0.1% | 64.5% | 4 | 2 | 1 |
| Halfnod deck, picked goal | 908 | 16.4% | 6.6% | 6.4% | 29.4% | 0.1% | 70.5% | 1 | 4 | 1 |
| Halfnod deck, full goal (upper bound) | 908 | 39.0% | 10.3% | 8.9% | 58.3% | 4.1% | 37.7% | 63 | 18 | 46 |

## Unreachable steps

| Split | Tasks | Steps | Reachable | Unreachable | Target outside filter | No target | Zero-size target | Target missing | Unreachable CLICK / TYPE / SELECT | Tasks with one or more |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| test_website | 142 | 1019 | 763 | 256 (25.1%) | 212 | 44 | 0 | 0 | 250 / 2 / 4 | 89 |
| test_task | 177 | 1339 | 1121 | 218 (16.3%) | 135 | 82 | 1 | 0 | 214 / 2 / 2 | 95 |

## Picked goal

At the first page of a task the model suggests six goals without seeing the task; the simulated user takes the suggestion with the highest token Jaccard to the task and pays its position in steps once.

| Split | Tasks | No usable suggestions | Mean position picked | Positions | Mean token Jaccard to task | Tasks with Jaccard 0 |
| :-- | --: | --: | --: | --: | --: | --: |
| test_website | 142 | 0 | 2.39 | 1: 65, 2: 24, 3: 20, 4: 12, 5: 8, 6: 13 | 0.09 | 35 |
| test_task | 177 | 0 | 2.40 | 1: 83, 2: 24, 3: 26, 4: 16, 5: 16, 6: 12 | 0.10 | 37 |

## Model calls and cost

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

## Playground tasks (test_website, steps per task)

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

## Methods

- **Linear item scan**: elements in reading order, page by page, with a "next page" item after each viewport page (Switch Control item mode).
- **Row-column scan**: rows, then items in the chosen row, page by page (the usual AAC default).
- **Scan tree, page cues only**: the optimal contiguous scan tree over a goal-free feature ranker.
- **Scan tree, MindAct ranker**: the same tree over MindAct (DeBERTa) candidate scores, normalised over the candidates. MindAct reads the task text, so compare it with the full-goal rows.
- **Halfnod tree**: the optimal scan tree over the feature ranker blended with the language model ranking.
- **Halfnod deck**: the 3 most likely actions first (a card with a value types or chooses it in one press; a macro can finish the next steps), then "Something else" and the optimal tree over the rest.
- Text entry: baselines use a row-column keyboard. Halfnod offers value chips first (the model's values, then value-like parts of the goal), then a keyboard with word completion from the goal (or from the page without a goal).
- Selects: baselines scan the options; the option position is estimated from the select's text, which lists its options. Halfnod offers chips that are visible options first.
- Regimes: no goal (the model sees only the page and previous actions), picked goal (see above), full goal (upper bound).
