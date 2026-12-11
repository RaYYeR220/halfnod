# Live benchmark: oracle presser on live sites, Dec 11/12

A perfect single-switch user (it always presses at the right moment) on six live websites, one run per mode, 1 s per item. Steps are highlight moves, presses are switch presses, both read from the extension's own session log from Start task to the last action. Halfnod got the goal as a phone goal message. These complement the Mind2Web benchmark; they are not user results.

Each run starts from a fresh browser profile (sites remember sort orders and recent searches). One run per mode on live pages that change: an earlier set of runs gave 90 instead of 64 row-column steps on Wikipedia, so read single-task differences with care. Model latency is the time to a usable answer from the production ranking API.

| Task | Site | Actions | Row-column steps | Halfnod steps | Row-column presses | Halfnod presses | Row-column s | Halfnod s |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| wikipedia | en.wikipedia.org | 4 | 64 | 6 | 22 | 8 | 69.9 | 11 |
| timeanddate | timeanddate.com | 5 | 99 | 44 | 30 | 18 | 104.2 | 51.4 |
| tmdb | themoviedb.org | 5 | 59 | 26 | 23 | 10 | 67 | 31.1 |
| bbcfood | bbc.co.uk/food | 5 | 79 | 39 | 28 | 18 | 85.8 | 45.4 |
| pydocs | docs.python.org | 4 | 52 | 26 | 25 | 18 | 57 | 30.4 |
| arxiv | arxiv.org | 5 | 50 | 12 | 24 | 10 | 54.7 | 17.4 |
| **Total (6 tasks done in both)** | | | **403** | **153** | **152** | **82** | **439** | **187** |

## Per task

- **wikipedia** (Type "krakow" into Search Wikipedia → Click Search → Click "Toggle Geography subsection" in the contents → Click "Climate" in the contents). Halfnod: done; 1 value card, 0 chips, 0 Next page; model 3/4 answers used, median 1.0 s (unused: 1 model). Row-column: done; 0 Next page.
- **timeanddate** (Type "krakow" into Search for city → Click the search button → Click "Kraków" in the results → Click the Hourly tab → Choose tomorrow's date in the day list). Halfnod: done; 0 value cards, 1 chip, 5 Next page; model 8/8 answers used, median 1.3 s. Row-column: done; 5 Next page.
- **tmdb** (Type "dune" into Search → Click "Dune: Part Two" in the suggestions → Click the film "Dune: Part Two" in the results → Click "Full Cast & Crew" → Click "Timothée Chalamet"). Halfnod: done; 0 value cards, 1 chip, 3 Next page; model 4/4 answers used, median 1.9 s. Row-column: done; 3 Next page.
- **bbcfood** (Type "lasagne" into Discover BBC Food → Click the search button → Click "All diets" → Click "Vegetarian" → Click the first recipe). Halfnod: done; 0 value cards, 0 chips, 2 Next page; model 5/5 answers used, median 1.5 s. Row-column: done; 2 Next page.
- **pydocs** (Choose "3.12" in the Python version list → Type "asyncio" into Quick search → Click Go → Click "asyncio — Asynchronous I/O" in the results). Halfnod: done; 0 value cards, 0 chips, 0 Next page; model 4/4 answers used, median 2.2 s. Row-column: done; 0 Next page.
- **arxiv** (Type "lecun" into Search term → Choose "Author(s)" in the field list → Click Search → Choose "Submission date (newest first)" in Sort results by → Click Go). Halfnod: done; 0 value cards, 1 chip, 0 Next page; model 6/6 answers used, median 1.4 s. Row-column: done; 0 Next page.

Per-action steps, presses and seconds are in `live-bench.json`.

