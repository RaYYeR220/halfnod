# Halfnod field session protocol

One person, six everyday tasks on live websites, each done twice: once with standard row-column scanning and once with Halfnod. The phone is the only switch. Every press, highlight step and task time is recorded by Halfnod's session log; the screen is recorded as well.

This is a pilot with the builder as the participant (n = 1, not a switch user). Report it as such.

## What you need

- A MacBook with Chrome, charged, on a stable network.
- A phone with a browser (Chrome on Android or Safari on iPhone), on the same internet connection or on mobile data.
- About 75 minutes: 15 for setup and warm-up, 45–60 for the twelve runs.

## Setup (once)

1. **Install the extension.** Download `extension-0.1.0-chrome.zip` from the release page <https://github.com/RaYYeR220/halfnod/releases/tag/v0.1.0-field> and unzip it. In Chrome open `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and choose the unzipped folder. Pin Halfnod to the toolbar (puzzle icon → pin). On the extension's card click **Details** and turn on **Allow in Incognito**: every run starts in a fresh Incognito window.
2. **Pair the phone.** Click the Halfnod icon → **Phone switch** → **Pair phone**. Scan the code with the phone's camera; the phone opens the Halfnod switch page and shows **Connected**. The popup says **Phone connected**. Keep the phone page open with the screen on for the whole session (it reconnects by itself if the screen locks).
3. **Phone language.** Goals are said in English. If the phone's browser runs in another language, switch the browser (or the phone) to English for the session, so dictation listens for English.
4. **Timing check.** Halfnod icon → **All options** → **Timing check** → **Start the timing check**. Twelve tries: press the phone when the box marked **Target** lights up. At the end Halfnod saves the suggested time per item. Write it down. Keep this time for both modes; do not change it during the session.
5. **Phone latency.** On the computer open https://halfnod.vercel.app/switch/latency, scan its QR code with the phone, press when the target flashes until 50 samples are recorded, then **Download JSON** and keep it with the session files.
6. **Check the other options** (same page): Halfnod menu = **Page scan, with a value card on top when Halfnod is confident**; Switches = **One switch**; Pause after **3** full rounds; **Ask the ranking service** on.
7. **Window.** Chrome at 100 % zoom, full screen (Ctrl+Cmd+F) so the page gets the most room above the Halfnod panel. Close other tabs.
8. **Warm-up (not recorded as a task).** Open <https://en.wikipedia.org/wiki/Special:Random>, press the phone once to turn Halfnod on, and spend two minutes in each mode: open a link, type a word with the scanning keyboard, use **Next page** and **Back**. Switch mode in the Halfnod popup (**Scanning**: Halfnod / Row-column).
9. **Clear the log after the warm-up.** All options → **Session log** → **Clear the log** → press again to confirm.

## The six tasks

Start each run in a **fresh Incognito window** at the start address (see "One run" below): sites remember things between visits (arXiv keeps the last sort order, weather sites the last city), and the second run of a task must not start where the first one ended. Say the goal only in Halfnod runs, exactly as written (dictation may drop accents; that is fine).

| # | Site | Task | Start address | Goal to say (Halfnod runs) | Done when |
|---|---|---|---|---|---|
| 1 | Wikipedia | Open the English Wikipedia article on Kraków and go to its Climate section. | https://en.wikipedia.org/wiki/Main_Page | Open the Wikipedia article on Kraków and go to the Climate section | The Kraków article is scrolled to **Climate** (the address ends in `#Climate`). |
| 2 | timeanddate | Show tomorrow's hour-by-hour weather forecast for Kraków. | https://www.timeanddate.com/weather/ | Show tomorrow's hour by hour weather in Kraków | The Kraków **Hourly** page has tomorrow's date chosen in its day list. |
| 3 | TMDB | Find the cast of the film Dune: Part Two and open the page of Timothée Chalamet. | https://www.themoviedb.org/ | Find the cast of Dune Part Two and open Timothée Chalamet's page | Timothée Chalamet's person page is open. |
| 4 | BBC Food | Find a vegetarian lasagne recipe on BBC Food. | https://www.bbc.co.uk/food | Find a vegetarian lasagne recipe | A recipe page from the lasagne results filtered to **Vegetarian** is open. |
| 5 | Python docs | Open the asyncio page of the Python 3.12 documentation. | https://docs.python.org/3/ | Open the asyncio page of the Python 3.12 documentation | The page **asyncio — Asynchronous I/O** of the **3.12** documentation is open. |
| 6 | arXiv | Find the newest arXiv papers by Yann LeCun, sorted by submission date. | https://arxiv.org/search/ | Find the newest arXiv papers by Yann LeCun | Author results for LeCun are listed with **Submission date (newest first)**. |

A usual path, for reference only (any path that reaches "done" counts):

1. Wikipedia: type `krakow` in Search Wikipedia → Search → in Contents open Geography → Climate.
2. timeanddate: type `krakow` in "Search for city, state or country" → search → Kraków → Weather Hourly tab → tomorrow in the day list (further down the page; the list is named "Next 24 hours").
3. TMDB: type `dune` in the search bar → "Dune: Part Two" in the suggestions → the film in the results → Full Cast & Crew (further down) → Timothée Chalamet.
4. BBC Food: type `lasagne` in "Discover BBC Food" → search → All diets → Vegetarian → first recipe.
5. Python docs: 3.12 in the version list (top left) → type `asyncio` in Quick search → Go → "asyncio — Asynchronous I/O".
6. arXiv: type `lecun` in the search box → Author(s) in the field list → Search → "Submission date (newest first)" in Sort results by → Go.

## Order

Alternate which mode goes first, so that learning a site helps both modes equally:

| Task | First run | Second run |
|---|---|---|
| 1 Wikipedia | Row-column | Halfnod |
| 2 timeanddate | Halfnod | Row-column |
| 3 TMDB | Row-column | Halfnod |
| 4 BBC Food | Halfnod | Row-column |
| 5 Python docs | Row-column | Halfnod |
| 6 arXiv | Halfnod | Row-column |

## One run, step by step

1. Close any Incognito window left from the last run (Incognito keeps cookies until its last window closes). Open a new one with Cmd+Shift+N and go to the start address with the trackpad and keyboard.
2. Close any cookie banner with the trackpad (TMDB: **Reject All**; BBC Food: **Reject additional cookies**). This is setup, not part of the task.
3. In the Halfnod popup choose the mode for this run (**Halfnod (predicted)** or **Row-column (standard)**). From here on, hands off the trackpad and keyboard.
4. Press the phone once: Halfnod turns on in this tab.
5. Wait for **Goal…** (at the end of the scan) to light up and press; then press **Start task**. The panel shows **Task running**. Time starts here.
6. **Halfnod runs only:** on the phone tap **Say what you want**, say the goal sentence, and check that the panel shows it after **Goal:**. If it was misheard badly, tap again and repeat it once. In row-column runs say nothing.
7. Do the task with the phone only. **Next page** scrolls down a screen; **Back** undoes the last change or goes back a page; **Keyboard** types into the field Halfnod thinks you want.
8. When the "done when" condition is on screen: **Goal…** → **Finish task**.

**Giving up.** If a run is stuck (the page broke, the item you need cannot be reached, or 8 minutes have passed), choose **Goal…** → **Give up task**. That run is logged as not completed. Do not retry it; note what happened.

**How long it takes.** A perfect presser at 1.0 s per item needed about 1–2 minutes per task in row-column mode and 10–60 seconds in Halfnod mode (`live-bench.md`). A person takes longer: a missed highlight costs a whole round of the list being scanned (10–20 s in row-column), and typing a six-letter word with the row-column keyboard takes about a minute on its own. Budget up to 5 minutes for a row-column run; give up after 8.

**What is scanned.** Halfnod scans the part of the page above its panel (about the top half of the window). Anything lower is reached with **Next page**; after the last screen, **Next page** goes back to the top.

**If something goes wrong outside the task** (the phone disconnects, the page reloads by itself): the panel says so and scanning pauses until the next press. Carry on; write a one-line note with the time.

## Recording

- **Screen:** press Cmd+Shift+5, choose **Record Entire Screen**, under **Options** set **Microphone: None**, then **Record**. One recording for the whole session is fine; stop it with the stop button in the menu bar.
- **Hand (optional):** a second phone or camera on a stand filming the switch phone and the hand, with the laptop screen in the background, so presses can be matched to the screen.
- **Notes:** keep a paper or text note with the run number, mode, start time and anything unusual (misheard goal, cookie wall, site change).

## Afterwards: export the session log

Halfnod icon → **All options** → **Session log** → **Export as JSON**. Chrome saves `halfnod-session-YYYY-MM-DD-HHMM.json` to Downloads. It holds a summary per task (mode, presses, steps, duration, completed, where the goal came from) and every event. It never contains what was typed or the goal text. Keep it with the screen recording and the notes; do not clear the log until the file is saved.

## What is measured

Per run, from **Start task** to **Finish task** (or **Give up task**): switch presses, highlight steps, seconds, completed or not, and for Halfnod runs where the goal came from (phone voice or typed). The same six tasks were also run by a simulated perfect presser; see `live-bench.md` in this folder for those numbers.
