# Global Connections Explorer

FDV Assignment 3 · interactive data exploration platform for the International Circular Materials Network 2025 archive.

**Team:** Usman Haroon (22i-1177) · Ali Bin Salman (22i-0894) · Hamza Farooq (22i-0912)

**What it is:** a single web page built with **D3 v7**. It loads the **full dataset** (218,291 messages, 13,618 trips, 2,250 shipments, 47 events, 1,259 check-ins, 24,012 accounts) and links seven views through one shared set of filters:
- timeline
- flow map
- communication network
- organization tree
- comparison panels
- evidence records
- a sticky bar for navigation and the current scope

Every number on screen can be traced to source rows with their original IDs.

---

## Start the platform

**Requirements:**
- Python 3 (any recent version; only the built-in web server is used)
- A current browser (Chrome, Edge or Firefox)
- No internet: D3 is included in `platform/vendor/`

```
cd platform
python serve.py
```
This opens **http://localhost:8000** in your browser (press Ctrl+C to stop). The page is ready in about 0.6 s.

- **`serve.py`** is Python's built-in web server with browser caching switched off, so a normal refresh always shows the current version.
- **`python -m http.server 8000`** also works, but the browser may then keep old JavaScript after an update; use Ctrl+Shift+R to reload fully.
- **A local server is required.** Opening `index.html` by double-click does not work, because browsers block a page from reading data files from disk; the page shows this message if you try.

The preprocessed data is already included in `platform/data/`, so the raw dataset is not needed to run the platform.

### Rebuild the data (optional)
The raw dataset is **not in this repository**; it is shared separately. To rebuild, place its CSV files in `Assignment-3-Dataset/data/` (next to `platform/`), or pass their folder to the script:
```
python scripts/preprocess.py                          # reads Assignment-3-Dataset/data, writes platform/data
python scripts/preprocess.py <raw data folder> <output folder>
```
- Standard library only, about 5 seconds.
- It validates every table: headers, unique IDs, joins, categories, dates inside 2025, arrival ≥ departure, receipt ≥ dispatch, quantity > 0, no overlapping memberships. **If anything fails it writes nothing.**
- It converts all dates to ISO, merges messages + topics + place mentions, and stores each distinct message text once (31.6 MB of CSV → 11.3 MB).
- No rows are dropped or pre-aggregated.

---

## Data release
- **Dataset:** the 2025 archive supplied with Assignment 3 (13 CSV files + `Data-dictionary.md`). It is shared separately, not stored in this repository; the fingerprints below identify the exact copy used.
- **Built:** `platform/data/` was built on 2026-11-28 (UTC) with Python 3.13.5. `platform/data/manifest.json` records the full SHA-256, row count and date formats of every raw file.
- **Our copy's dates:** every date in our copy is M/D/YYYY (the data dictionary says ISO), which is how CSVs look after being re-saved by Excel. The preprocessing reads both formats and gives identical output either way (tested).

| File | Rows | SHA-256 (first 16) |
|---|---|---|
| conversations | 218,291 | 01f8fb72dde648b3 |
| tags | 218,291 | 4583a9abb4fa2456 |
| mentions | 64,082 | 0a9150d6493fd682 |
| people | 24,012 | 24e3789b38d09a42 |
| trips | 13,618 | 185bcf0b6db4dd66 |
| memberships | 3,310 | a8808df52e6ce325 |
| shipments | 2,250 | fdd0a1ba05230d2f |
| attendance | 1,259 | 1131ca12275621d9 |
| events | 47 | aa88c67ad4f47ac9 |
| organizations | 40 | f3aabbcb03d2014d |
| locations | 24 | 85dc8336979ee8fa |
| countries | 6 | f25fbd6d1ae54888 |
| projects | 4 | 3e57d998b5d4bd6b |

On load, the page compares the rows it read with the manifest. The header shows **"✓ row counts match manifest"**.

---

## Where to start (demo guide)

**Page layout, top to bottom:**
1. **Header:** totals, load time, the **Timing test** button and the **Auto / Light / Dark** colour switch (remembered between visits).
2. **Timeline:** always visible; it sets the dates for every view.
3. **Tab bar** (stays at the top while scrolling): **Questions | Map | Network | Organization tree** chooses the view shown below it. Filters and selections carry across all of them. The right side shows the active dates, period A, the number of filters and the current selection (**Records ↓**, ×, **Reset**).
4. **The chosen view.**
5. **Evidence records:** always visible; the source rows behind whatever is selected.

Each card keeps one key line visible (what the marks mean, the units, the date field). The rest of its explanation is folded under **How to read this**.

**Left sidebar:** shared filters, all in UTC, in collapsible groups. **Reset all** sits next to the title.
- **Dates:** date inputs plus presets. **H1/H2 = halves** and **Q1–Q4 = quarters** of 2025 (hover for dates); any month.
- **Account type:** people / service accounts.
- **Topic.**
- **Organization:** consortium → institute → unit.
- **Project:** members while their membership is active, with an option for "only messages to fellow members".
- **Places:** country and city type (folded by default; it opens automatically when one of them is set).

### The three live tests
1. **Compare activity across two periods.**
   - Choose period A (e.g. the **H1** preset, or drag across the timeline), click **Pin dates as period A**, then choose period B (e.g. **H2**).
   - The table under the timeline shows both periods as totals and **messages per day**, with the % change, at the same filters.
   - The **Questions** tab shows A and B for every project rate (Question 1) and the city rank agreement (Question 2).
2. **Follow a map flow to its source records.**
   - Open the **Map** tab and click a line (e.g. Wrenford → Port Alder). The evidence panel lists its **trip IDs** (700 legs, R00022 …).
   - Switch the map to **Shipments**: the same selection now lists **shipment IDs**.
   - **Download CSV** exports every row.
3. **Check an interpretation using linked views.**
   - In the **Organization tree** tab, click an institute (e.g. Dispatch Exchange). Every view narrows to it, and buttons offer **See its links in the Network**, its people's trips on the **Map**, and **its messages**.
   - Click a project number in that row to add the project filter.
   - In the **Network** tab, click a cell: the side panel shows its endpoints, the timeline redraws for that link, and the evidence panel lists its messages (filter by topic, search the text).

### Views
| View | Shows | Click to |
|---|---|---|
| Timeline | Messages per day, people and service accounts in separate panels (separate scales), daily or 7-day average | drag to set dates; pin period A |
| Flow map | Directed lines origin → destination at the fictional coordinates. **Trips** (legs or distinct travellers; arrival or departure date) or **Shipments** (equipment units or consignments; receipt or dispatch date), never combined. City or country grouping; event venue rings | select a city (all its flows; arrivals/departures) or a line |
| Communication network | Direction-aware matrix, row = sender's institute/unit, column = recipient's; diagonal = messages inside one group | select a directed link: endpoints, topics, messages |
| Organization tree | Consortium → institute → unit with people and **distinct** active project members on a snapshot date (Any = each person once) | filter to a branch / a project |
| Investigation questions | Shows the text of each question, then its comparison. **Question 1 · Projects:** projects vs a no-project baseline (rates per member per 30 days). **Question 2 · Cities:** cities on trip legs, units and check-ins side by side, with Spearman rank agreement | set the project / select a city |
| Evidence | Source rows with original IDs: messages, trips, shipments, events (+ check-ins) | search text, expand events, export CSV |

**Clutter rules (stated in the views):**
- The map draws the 40 largest flows by default (slider). The rest stay in the evidence list, and a selected city draws all of its flows.
- The evidence panel shows 200 rows at a time.

**Empty states:** every view says so when a filter leaves nothing, and offers Reset.

### Measures and date fields
| Measure | Row counted | Date field |
|---|---|---|
| Messages | one `conversations` row (sender → recipient) | send time (UTC) |
| Trip legs / distinct travellers | one `trips` row / distinct `person_id` | arrival (or departure) |
| Equipment units / consignments | sum of `quantity` / one `shipments` row | receipt (or dispatch) |
| Check-ins | one `attendance` row at a confirmed event (drill E047 shown but excluded from comparisons) | event date |
| Project members | distinct people with an active membership (start inclusive, end exclusive) | snapshot date |

---

## Investigation and findings
- **`docs/user-guide.md`:** how each part of the dashboard works (what it shows, how to read it, every control, how its numbers are calculated) and how to trace one number from a click to the raw CSV rows, with the owner of each part.
- **`docs/investigation-plan.md`:** the two questions, planned before the charts (comparison, what is counted, competing explanations, views and controls, tests), plus the annotated decision that changed after exploring the data.
- **`docs/findings.md`:** the two findings, with the platform state (click path), counts and rates, figures (`docs/figures/`), source IDs, a check of a displayed number against raw rows, the alternative interpretation and limits, and a verdict.
  - **Q1:** sharing a project does not make people message each other more; Field Clinics members travelled 65% more in H2, around the autumn clinics.
  - **Q2:** trips, shipments and events rank cities differently; Port Alder's trip lead is a local shuttle.

---

## Verification
| Command | What it checks | Result |
|---|---|---|
| `node --no-warnings analysis/check_platform.mjs` | Runs the platform's own loading and filter code in Node and compares 61 counts with values computed independently from the raw CSVs with pandas (filters, date anchors, map flows, matrix cells, tree snapshot, Q1/Q2 comparison figures) | 61 / 61 pass |
| `node --no-warnings analysis/ui_smoke_test.mjs` | Drives the running page in headless Chrome through 34 edge-case scenarios and checks for errors and for agreement between views | 46 / 46 pass, 0 JS errors |
| `python analysis/plan_checks.py "Assignment-3-Dataset/data"` | Every figure in the investigation plan | reproduces the plan |
| `python analysis/findings_checks.py "Assignment-3-Dataset/data"` | Every figure and source ID in the findings | reproduces the findings |
| `node --no-warnings analysis/capture_figures.mjs` | Regenerates the findings figures from the running platform | 7 figures |

The browser scripts need the server running on port 8765 (`cd platform && python serve.py 8765 --no-browser`), Node 18+ and Google Chrome. The two Python scripts need the raw dataset (shared separately) in `Assignment-3-Dataset/data/` and pandas; `check_platform.mjs` needs only the repository.

---

## Performance
Measured with `node --no-warnings analysis/measure_timing.mjs`: 3 cold loads with the cache disabled, medians. Device: HP 250 G10 laptop, Intel Core i5-1334U, 16 GB RAM, Windows 11, Chrome 158, on battery.

| | |
|---|---|
| Page ready (full dataset, from navigation) | **0.62 s** (fetch 127 ms, parse + index 247 ms, first render 143 ms) |
| Interactions, click → screen updated (16 typical actions) | median **136 ms**, slowest **250 ms** |

The **Timing test** button in the header runs the same 16 interactions on any machine. Method and the full table are in `docs/performance.md`.

---

## Project layout
```
README.md                  this file
STEPS.md                   what was done in each step, and how
docs/                      investigation-plan.md, findings.md, performance.md, figures/
scripts/preprocess.py      raw CSVs -> validated, compact platform/data
platform/                  the dashboard: run `python serve.py` here
  index.html, css/styles.css
  js/data.js   state.js   query.js   filters.js   timeline.js   map.js   network.js
     tree.js   compare.js  evidence.js  nav.js   perf.js   theme.js   util.js   main.js
  serve.py                 local web server with caching off
  data/                    preprocessed data + manifest.json (generated)
  vendor/d3.v7.min.js      D3 v7.9.0 (ISC licence)
analysis/                  verification, measurement and figure scripts (see Verification)
Assignment-3-Dataset/      raw data (not in the repository; shared separately, place it here to rebuild)
```

---

## Contributions
Each member owns the files below and can trace one measure or interaction end to end (data row → filter rule → view).

| Member | Owned work | Traces in the demo |
|---|---|---|
| **Ali Bin Salman** (22i-0894) | **Data and shared filtering:** data profiling; `scripts/preprocess.py` (validation, date normalisation, manifest); `js/data.js` (loading, typed arrays, integrity check); `js/state.js` and `js/query.js` (shared state, every filter rule); `js/filters.js` (sidebar); `js/timeline.js` (timeline, brush, period A vs B); `analysis/check_platform.mjs` | **Messages per day, H1 vs H2:** brush or preset → `state.range` → `messagesInRange` / `dailyMessageCounts` (per-day index) → timeline table; e.g. people's messages in July = 17,204 |
| **Usman Haroon** (22i-1177) | **Places and evidence:** `js/map.js` (flow map: trips/shipments modes, date anchors, city/country, clutter rule, event venues); `js/evidence.js` (records, search, CSV export); `js/compare.js` Q2 city comparison and Spearman ρ; Finding 2; `js/nav.js`, `js/perf.js`, `analysis/measure_timing.mjs`, `docs/performance.md` | **Wrenford → Port Alder = 700 trip legs:** click the line → `aggregateFlows` → selection test → `tripsFiltered` → evidence trip IDs R00022 … → `awk` on `trips.csv` gives 700 |
| **Hamza Farooq** (22i-0912) | **Organizations and projects:** `js/network.js` (direction-aware matrix, endpoints panel); `js/tree.js` (hierarchy, snapshot membership counts); `js/compare.js` Q1 project table (rates, fellow-member baseline, sensitivity switches); investigation plan and Finding 1; `analysis/plan_checks.py`, `analysis/findings_checks.py`, `analysis/ui_smoke_test.mjs` | **J04 → fellow members = 81 messages (2.05% vs 1.94% baseline):** Project = J04 + "fellow members" → `messageTest` (active on send day, recipient listed on J04) → network total 81 → Q1 row; e.g. message M000639 |

**Shared work:**
- Choosing the two questions and the annotated plan decision.
- Reviewing each other's views.
- The code review and bug-fix pass (STEPS 4.9).
- Rehearsing the three live tests.

---

## Known limitations
- **Network cells and the timeline brush need a mouse.** Keyboard users reach the same selections through the network side panel's link buttons and the sidebar date inputs and presets.
- **The map's "Spread cities" view is schematic** (labelled as such). The default map uses the true fictional coordinates.
- **Some questions the data cannot answer:**
  - Trips are single legs in a sparse ledger, so journeys and motives cannot be reconstructed.
  - Messages and trips carry no project ID.
  - Shipments record no carrier.
  - Attendance does not establish why anyone travelled.

  See the limits in `docs/findings.md`.
