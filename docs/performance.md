# Performance note

The platform loads and filters the **full dataset**: all 218,291 messages, 13,618 trips, 2,250 shipments, 47 events, 1,259 check-ins and 24,012 accounts. Nothing is sampled or pre-aggregated.

## Device and browser
| | |
|---|---|
| Laptop | HP 250 15.6 inch G10 Notebook PC |
| CPU | 13th Gen Intel Core i5-1334U (10 cores, 12 threads) |
| Memory | 15.7 GB |
| OS | Windows 11 Pro (10.0.26200) |
| Browser | Chrome 158 (headless, driven through the DevTools protocol in real time) |
| Power | on battery during the measurement |
| Server | `python -m http.server` on the same machine |

## How it was measured
- `node --no-warnings analysis/measure_timing.mjs` loads the page **3 times with the browser cache disabled**, so the data files are fetched every time. It runs the built-in timing test after each load and reports the median of the three runs.
- **Load times** come from `performance.now()` marks in `js/data.js` and `js/main.js`.
- **Interaction times** run from the moment a filter or selection changes until the browser has painted the result (two animation frames). They include filtering, D3 re-rendering of every linked view, and layout.
- **The same test can be run by hand on any machine:** click **Timing test** in the header. The dialog lists every step and offers "Copy as text".

## Results (median of 3 cold loads)
| Load | Time |
|---|---|
| Fetch the 11.3 MB of preprocessed data | 127 ms |
| Parse and index (typed arrays, lookups) | 247 ms |
| First render of all views | 143 ms |
| **Page ready, from navigation start** | **0.62 s** (runs: 0.62, 0.45, 1.30 s) |

| Interaction (click → painted) | Time |
|---|---|
| Timeline: select H1 | 73 ms |
| Timeline: pin H1 as A, select H2 | 121 ms |
| Sidebar: organization = Dispatch Exchange | 250 ms |
| Sidebar: project = J04 members | 225 ms |
| Sidebar: topic = methods | 170 ms |
| Reset all filters | 232 ms |
| Map: switch to shipments | 136 ms |
| Map: group by country | 78 ms |
| Map: back to trips by city | 134 ms |
| Map: select Port Alder | 168 ms |
| Network: select Meridian Lab → Dispatch Exchange | 200 ms |
| Network: unit level (24×24) | 199 ms |
| Tree: snapshot 1 Jul | 132 ms |
| Comparison: Q2 cities tab | 116 ms |
| Evidence: search text "calibration" | 100 ms |
| Reset all filters | 113 ms |
| **Median / slowest** | **136 ms / 250 ms** |

A later run in a warm browser tab (the dialog's own run) gave a 0.56 s page load and a median of **67 ms** (slowest 233 ms) for the same interactions. Times vary with what else the laptop is doing; every figure stayed under a quarter of a second.

## Why it is fast enough
- **Preprocessing** (`scripts/preprocess.py`) stores each of the 7,313 distinct message texts once, so the browser downloads 11.3 MB instead of 31.6 MB.
- **Messages sit in typed arrays** (one per column), and they are in time order, so a date range is one contiguous slice found through a per-day index rather than a scan.
- A filter change recomputes about 5 ms of counts (measured in Node by `analysis/check_platform.mjs`). The rest of each interaction is D3 redrawing the views and the browser painting.
- The evidence table renders 200 rows at a time ("show 200 more"). The map draws the largest flows (the rule is stated under it), with every row still listed in the evidence panel.

## Second device: Usman Haroon's laptop

| | |
|---|---|
| Laptop / CPU / RAM | Model code 20VE / 11th Gen Intel Core i5-1135G7 @ 2.40 GHz (4 cores, 8 threads) / 8 GB (7.79 GB usable) |
| Logical CPU cores | 8 |
| OS | Windows 11 Home, version 26H2 (OS build 26300.9974) |
| Browser | Opera (Chromium 157), normal window |
| Power | Plugged in and charging (battery rose from 91% to 93% during the runs) |
| Server | `python serve.py` on the same machine |
| Dataset | Full dataset: 218,291 messages, 13,618 trips, 2,250 shipments, 47 events, 1,259 check-ins, 24,012 accounts |

**Method.** On 29 Nov 2026, the header's **Timing test** button was run three times, each after a full reload (Ctrl+Fn+F5) so the data files were fetched again. Every median below is taken over those three runs. A first load before these runs, with a cold browser, took 1.76 s to be ready; it is not included in the tables.

### Load (3 full reloads)

| Step | Run 1 | Run 2 | Run 3 | Median |
|---|---|---|---|---|
| Fetch 11.3 MB of preprocessed data | 126 ms | 123 ms | 122 ms | 123 ms |
| Parse and index | 221 ms | 216 ms | 202 ms | 216 ms |
| First render of all views | 55 ms | 52 ms | 56 ms | 55 ms |
| **Page ready (from navigation start)** | 623 ms | 615 ms | 582 ms | **615 ms** |

### Interaction (click until the browser has painted the result)

| Interaction | Run 1 | Run 2 | Run 3 | Median |
|---|---|---|---|---|
| Timeline: select H1 | 64 | 65 | 62 | 64 ms |
| Timeline: pin H1 as A, select H2 | 93 | 92 | 93 | 93 ms |
| Sidebar: organization = Dispatch Exchange | 72 | 71 | 67 | 71 ms |
| Sidebar: project = J04 members | 76 | 64 | 104 | 76 ms |
| Sidebar: topic = methods | 65 | 67 | 62 | 65 ms |
| Reset all filters | 88 | 80 | 84 | 84 ms |
| Map: switch to shipments | 45 | 50 | 36 | 45 ms |
| Map: group by country | 33 | 33 | 32 | 33 ms |
| Map: back to trips by city | 55 | 50 | 49 | 50 ms |
| Map: select Port Alder | 69 | 56 | 52 | 56 ms |
| Network: select Meridian Lab → Dispatch Exchange | 66 | 112 | 103 | 103 ms |
| Network: unit level (24×24) | 64 | 70 | 73 | 70 ms |
| Tree: snapshot 1 Jul | 29 | 29 | 22 | 29 ms |
| Questions: Question 2 cities tab | 33 | 33 | 33 | 33 ms |
| Evidence: search 'calibration' | 34 | 34 | 34 | 34 ms |
| Reset all filters | 55 | 39 | 66 | 55 ms |
| **Run median / slowest** | 64 / 93 | 60 / 112 | 62 / 104 | **63 / 112 ms** |

Across all 48 interaction measurements (3 runs × 16 steps), the median was 63 ms, the fastest 22 ms and the slowest 112 ms. Every interaction stayed under about 0.11 s.

Measured by Usman Haroon (22i-1177).

## Third device: Hamza Farooq's laptop

| | |
|---|---|
| Device / CPU / RAM | DESKTOP-JH0MP8V / AMD Ryzen 7 7730U with Radeon Graphics @ 2.00 GHz (8 cores, 16 threads) / 16 GB (13.9 GB usable) |
| Graphics | AMD Radeon (TM) Graphics (2 GB) |
| Logical CPU cores | 16 |
| OS | Windows 11 Home (OS build 10.0.26200), 64-bit, x64-based processor |
| Browser | Chrome 158, normal window |
| Server | `python serve.py` on the same machine |
| Dataset | Full dataset: 218,291 messages, 13,618 trips, 2,250 shipments, 47 events, 1,259 check-ins, 24,012 accounts |

**Method.** On 30 Nov 2026, the header's **Timing test** button was run three times (13:36, 13:37 and 13:38), each after a full page reload, so the load figures below are three separate page loads rather than three runs on one load. Every median is taken over those three runs.

### Load (3 full reloads)

| Step | Run 1 | Run 2 | Run 3 | Median |
|---|---|---|---|---|
| Fetch 11.3 MB of preprocessed data | 116 ms | 121 ms | 118 ms | 118 ms |
| Parse and index | 497 ms | 600 ms | 562 ms | 562 ms |
| First render of all views | 132 ms | 169 ms | 152 ms | 152 ms |
| **Page ready (from navigation start)** | 1021 ms | 1165 ms | 1053 ms | **1053 ms** |

### Interaction (click until the browser has painted the result)

| Interaction | Run 1 | Run 2 | Run 3 | Median |
|---|---|---|---|---|
| Timeline: select H1 | 150 | 161 | 157 | 157 ms |
| Timeline: pin H1 as A, select H2 | 195 | 197 | 224 | 197 ms |
| Sidebar: organization = Dispatch Exchange | 164 | 150 | 133 | 150 ms |
| Sidebar: project = J04 members | 170 | 152 | 134 | 152 ms |
| Sidebar: topic = methods | 127 | 148 | 117 | 127 ms |
| Reset all filters | 173 | 200 | 183 | 183 ms |
| Map: switch to shipments | 84 | 85 | 84 | 84 ms |
| Map: group by country | 33 | 32 | 33 | 33 ms |
| Map: back to trips by city | 101 | 100 | 100 | 100 ms |
| Map: select Port Alder | 99 | 117 | 137 | 117 ms |
| Network: select Meridian Lab → Dispatch Exchange | 151 | 171 | 148 | 151 ms |
| Network: unit level (24×24) | 133 | 134 | 135 | 134 ms |
| Tree: snapshot 1 Jul | 33 | 28 | 32 | 32 ms |
| Questions: Question 2 cities tab | 50 | 33 | 33 | 33 ms |
| Evidence: search 'calibration' | 83 | 84 | 83 | 83 ms |
| Reset all filters | 84 | 83 | 83 | 83 ms |
| **Run median / slowest** | 114 / 195 | 126 / 200 | 125 / 224 | **122 / 224 ms** |

Across all 48 interaction measurements (3 runs × 16 steps), the median was 122 ms, the fastest 28 ms and the slowest 224 ms. Every interaction stayed under about 0.23 s.

Parsing and indexing is the slowest step on this machine (562 ms, against 216 ms on the second device and 247 ms on the first), and it is what carries page-ready past one second. The interaction times sit roughly twice the second device's while keeping the same shape: the grouped map and tree steps are the quickest, and pinning a timeline period against another is the slowest.

Measured by Hamza Farooq (22i-0912).

## Member contributions

The full table, with the files each member owns and the number each traces in the demo, is in the "Contributions" section of `README.md`. In short:

- **Ali Bin Salman (22i-0894):** data pipeline and validation (`scripts/preprocess.py`), data loading and the shared filter state, the sidebar filters, and the timeline with period A vs B comparison.
- **Usman Haroon (22i-1177):** the flow map (trips and shipments modes), the evidence panel, the Question 2 city comparison, Finding 2, and the timing test (`js/perf.js`, `analysis/measure_timing.mjs`) with this note.
- **Hamza Farooq (22i-0912):** the communication matrix, the organization tree, the Question 1 project table, the investigation plan, Finding 1, and the independent checks of the findings.

Shared: choosing the two questions, reviewing each other's views, the code review and bug-fix pass, and rehearsing the live tests.
