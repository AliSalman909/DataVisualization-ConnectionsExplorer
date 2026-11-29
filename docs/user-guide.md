# User guide: how the Global Connections Explorer works

This guide explains each part of the dashboard: what it shows, how to read it, what each control does, how its numbers are calculated, and how to **trace one number from a click back to the raw CSV rows**. Each section names the team member who owns that part and explains it in the demo.

- **Start the dashboard:** `cd platform`, then `python serve.py` (opens http://localhost:8000).
- **The questions** in depth: `docs/investigation-plan.md`. **The answers:** `docs/findings.md`.

| Section | Owner |
|---|---|
| [1 How the page is organised](#1-how-the-page-is-organised) | everyone |
| [2 From a click to a number](#2-from-a-click-to-a-number-the-shared-machinery) | Ali Bin Salman |
| [3 Sidebar filters](#3-sidebar-filters) | Ali Bin Salman |
| [4 Timeline](#4-timeline) | Ali Bin Salman |
| [5 Questions tab](#5-questions-tab) | Question 1: Hamza Farooq · Question 2: Usman Haroon |
| [6 Map](#6-map) | Usman Haroon |
| [7 Network](#7-network) | Hamza Farooq |
| [8 Organization tree](#8-organization-tree) | Hamza Farooq |
| [9 Evidence records](#9-evidence-records) | Usman Haroon |
| [10 Tab bar, theme, timing test](#10-tab-bar-light--dark-timing-test) | Usman Haroon |
| [11 Data preparation](#11-data-preparation) | Ali Bin Salman |
| [12 Common questions](#12-common-questions) | everyone |

---

## 1 How the page is organised

```
┌ Header ─ totals · ✓ row counts match · ready in 0.6 s · Timing test · Auto/Light/Dark ┐
│ Sidebar  │ Timeline (always visible: sets the dates)                                   │
│ filters  ├──────────────────────────────────────────────────────────────────────────┤
│ (shared  │ Tab bar: Questions | Map | Network | Organization tree   dates · filters · │
│  by all  │          selection · Reset          (stays at the top while scrolling)     │
│  views)  ├──────────────────────────────────────────────────────────────────────────┤
│          │ The chosen view                                                            │
│          ├──────────────────────────────────────────────────────────────────────────┤
│          │ Evidence records (always visible: the rows behind what is selected)        │
└──────────┴──────────────────────────────────────────────────────────────────────────┘
```

**Three ideas run through the whole dashboard:**
1. **One set of filters for everything.** Changing the dates, an organization or a project changes every view at once, so their numbers always describe the same slice of data.
2. **A selection.** Clicking something specific (a map line, a city, a network cell, an event ring) *selects* it. The evidence panel then lists exactly the records behind it. The selection's name appears in the tab bar, with × to clear it.
3. **Every number traces back to rows.** The evidence panel shows original IDs (M000001, R00022, S00002, E043) that you can find in the raw CSV files.

**Each card** shows one key line (what the marks mean, the units, the date field). The rest is under **How to read this**.

---

## 2 From a click to a number: the shared machinery
**Owner: Ali Bin Salman**

Every number on screen follows the same path:

```
raw CSV  ──preprocess.py──►  platform/data  ──data.js──►  arrays in the browser
                                                              │
   click / filter ──► state.js (setState) ──► query.js (filter rule) ──► view draws ──► evidence lists rows
```

| Step | File | What happens |
|---|---|---|
| 1 | `scripts/preprocess.py` | Checks the raw CSVs, converts dates to ISO, writes compact files (section 11) |
| 2 | `platform/js/data.js` | Loads the files. Messages go into **typed arrays**, one per column (sender, recipient, day, topic, place mentioned, text). It also builds lookups: person → unit → institute → consortium, and each person's project memberships |
| 3 | `platform/js/state.js` | Holds **one state object** (dates, filters, selection, view choices). A view never talks to another view: it calls `setState({...})`, and every view redraws from the same state |
| 4 | `platform/js/query.js` | Holds **every counting rule**, so a filter means the same thing in every view (table below) |
| 5 | view files | Each view asks `query.js` for its rows or counts, then draws them with D3 |

**How dates are stored:** every date is a *day number*: 0 = 1 Jan 2025, 364 = 31 Dec 2025, 365 = 1 Jan 2026. A date range `[start, end)` includes `start` but not `end`. So July is `[181, 212)`, and H1 is `[0, 181)`. Messages are stored in time order, so a date range is one continuous block of rows; `dayStart[d]` gives the first message of day `d`.

**The filter rules** (`query.js`):

| Filter | Messages | Trips | Shipments | Events |
|---|---|---|---|---|
| Dates | send time | **arrival** (or departure) | **receipt** (or dispatch) | event date |
| Account type, topic | ✓ | – | – | – |
| Organization | either end (sender or recipient) in the branch | traveller in the branch | – (no person on a shipment) | check-ins narrowed |
| Project | sender is a member on that day | traveller is a member on that day | – | check-ins narrowed |
| "Only messages to fellow members" | recipient listed on the same project | – | – | – |
| Country, city type | – | destination city | destination city | venue |

A selection adds one more test, but only to the records it is about: a map city selects trips or shipments, a network cell selects messages, an event ring selects events.

**Correctness checks:**
- `node --no-warnings analysis/check_platform.mjs` runs `data.js` and `query.js` in Node and compares 61 counts with pandas on the raw CSVs.
- `analysis/ui_smoke_test.mjs` drives the real page through 34 scenarios and checks that the views agree with each other.

---

## 3 Sidebar filters
**Owner: Ali Bin Salman · `platform/js/filters.js`**

| Control | What it does |
|---|---|
| **From / To (inclusive)** | Sets the date range. Moving one end past the other drags the other end along (always at least 1 day) |
| **Year, H1, H2, Q1–Q4** | Shortcuts. **H = half year** (H1 = 1 Jan–30 Jun, 181 days; H2 = 1 Jul–31 Dec, 184 days). **Q = quarter** (Q1 = Jan–Mar …). Hover for the dates. These are *not* the investigation questions |
| **Pick a month** | Selects one calendar month |
| **Account type** | All / People / Service accounts (the 12 automated accounts A01–A12). Messages only |
| **Topic** | One of the four assigned topics. Messages only |
| **Organization** | A consortium, institute or unit. Messages with either end in it; trips and check-ins by its people |
| **Project** | Members of J01–J04 while their membership is active (start inclusive, end exclusive) |
| **Only messages to fellow members** | With a project chosen: keeps messages whose recipient is also on that project |
| **Places: Country, City type** | Hub (6) / secondary (18). Applies to destinations and venues. This group is folded until used |
| **Reset all** | Clears every filter, the selection and period A. View choices (tab, map mode, …) are kept |

The groups fold (click the group title). A group holding an active filter opens by itself, so no filter is ever hidden.

---

## 4 Timeline
**Owner: Ali Bin Salman · `platform/js/timeline.js`**

**What it answers:** how much messaging happened each day, and how two periods compare.

**How to read it:**
- **Top panel (blue):** messages per day sent by **people**.
- **Bottom panel (orange):** messages per day sent by **service accounts**.
- They have **separate y-scales**. People send about 560 a day and service accounts about 16 a day, so one shared scale would flatten the orange line. The orange spike is **25–31 August**, when all 12 service accounts sent 966 notices a day.
- **Hover:** shows the exact values for that day.
- **Show 7-day average:** smooths the weekly up-and-down pattern (a centred 7-day mean).
- **The table under the chart:** exact totals for the selected dates, and the **rate per day**.

**Controls:**
- **Drag across the chart** to select dates. The selection snaps to whole UTC days and sets the date range for every view. Click outside the selection to go back to the full year.
- **Pin dates as period A**, then select another period (B). The table shows A and B side by side, with the **% change in messages per day**. Periods of different length are compared fairly because both are divided by their number of days.

**How it's calculated:**
- `dailyMessageCounts` (in `query.js`) goes through all 218,291 messages once. It keeps those passing the current filters (not the dates), and adds 1 to the sender type's count for that day.
- The table sums those daily counts over the selected days.
- A network-cell selection also applies, so the timeline then shows that one relationship over time.

**Trace one number: people's messages in July = 17,204**
1. Sidebar: Pick a month → **July** (day range `[181, 212)`), Account type → **People**.
2. The table under the timeline shows **People msgs 17,204** (≈ 555 per day).
3. In code: `dailyMessageCounts` counts messages whose sender is not a service account, per day; the table adds days 181 to 211.
4. The evidence panel's Messages tab shows the same 17,204 rows.
5. Raw check: rows of `conversations.csv` with a July timestamp whose `sender_id` does not start with "A" = 17,204 (checked in `analysis/check_platform.mjs`).

---

## 5 Questions tab
`platform/js/compare.js` (calculations in `query.js`)

This tab prints each investigation question in full, then the comparison that answers it, recomputed for the current dates and filters. **Pin period A on the timeline** and every rate shows A next to B.

### Question 1 · Projects
**Owner: Hamza Farooq**

> Do the four projects differ in how active their members are, and does sharing a project make people message each other more?

**How to read the table** (one row per project, plus **No project**, the 20,969 people never on a project):

| Column | Meaning |
|---|---|
| Members | distinct people active on the project at some point in the dates |
| Msgs / member / 30 d | messages sent while active ÷ days of active membership × 30. A *rate*, so a big project or a short membership doesn't distort it |
| To fellow members (baseline) | share of members' messages sent to someone on the same project. Below it: the **baseline**, the share of *no-project* people's messages that reach that project's members, and the ratio. **A ratio near 1× = no more than chance** |
| Trip legs / member / 30 d | trips made while active, as a rate (dated by arrival) |
| Travellers | distinct people behind those trips |

**Controls:**
- The two checkboxes are the plan's **sensitivity checks**: drop the two high-volume institutes (Meridian Lab, Dispatch Exchange), or drop people on 2+ projects. Does the result still hold?
- Click a row to filter every view to that project's members.

**How it's calculated:** `projectComparison`.
- For each message in the dates, if the sender was an active member of project P on the send day, it counts for P. If the recipient is listed on P, it also counts as "to fellow".
- No-project senders build the baseline.
- Member-days = the overlap of each membership with the dates.

**Trace one number: J04 = 0.637 messages per member per 30 days**
1. No filters, full year. The table's J04 row shows **0.637**.
2. In code: J04 members sent **3,947** messages while active, over **185,936** member-days → 3,947 ÷ 185,936 × 30 = 0.6368.
3. To see those 3,947 messages: Project = **J04 Inventory Review**; the Messages tab lists 3,947 rows (e.g. M000639).
4. Raw check: `python analysis/findings_checks.py "Assignment-3-Dataset/data"` recomputes 3,947 from `memberships.csv` and `conversations.csv`.

### Question 2 · Cities
**Owner: Usman Haroon**

> Do trips, shipments and events point to the same cities, and does that change between the first half (H1) and second half (H2) of 2025?

**How to read it:**
- One row per city, sorted by trip legs (change with **Order**). Hub cities are in bold.
- **Three bar columns, each with its own scale and unit:** trip legs (violet, by arrival), equipment units (green, by receipt), check-ins at confirmed events (grey, by event date; the drill E047 is excluded). **They are never added together.**
- **Rank agreement (Spearman ρ):** do two measures put the cities in the same order? 1 = same order, 0 = unrelated, below 0 = opposite.
- **All cities / Hubs / Secondary:** the within-tier comparison from the plan.

**Controls:** hover a city for shares, distinct travellers and events. Click a city to open the Map with it selected.

**How it's calculated:**
- `cityComparison` counts, per destination city, trip legs, equipment units and check-ins.
- `spearman` ranks each column (ties get their average rank, as pandas does) and correlates the ranks.

**Trace one number: ρ(legs, units) = 0.62 across all cities, 0.13 across secondary cities**
1. Full year, All cities → **0.62**. Click **Secondary** → **0.13**.
2. This means: trips and shipments agree only because the six hubs lead on both; among the smaller cities the agreement disappears.
3. Raw check: `analysis/findings_checks.py` prints the same ρ values from the raw files.

---

## 6 Map
**Owner: Usman Haroon · `platform/js/map.js` (aggregation in `query.js`)**

**What it answers:** where people travelled and where equipment went.

**How to read it:**
- **Each line = one origin → destination pair.** **Line width** = the chosen measure. **The arrowhead marks the destination.** A→B and B→A curve to opposite sides, so both directions stay visible.
- **Violet = trips, green = shipments.** They are separate modes, never combined.
- **Black dots** = hub cities; **open circles** = secondary cities. Shaded boxes group each country's 4 cities (fictional, so no real borders are drawn). The dotted grid is 1° of longitude/latitude.
- **Dashed rings** = venues of confirmed events in the dates; ring size = check-ins.
- **Country view:** one circle per country; circle size = volume that stays inside the country.

**Controls:**
| Control | Options |
|---|---|
| Show | Trips / Shipments |
| Line weight | trip legs or distinct travellers · equipment units or consignments |
| Dated by | arrival or departure · receipt or dispatch (also changes the evidence panel) |
| Group by | Cities / Countries |
| Lines drawn | the N largest flows (default 40). The legend says how many are drawn and what share they carry; the rest stay in the evidence panel. A selected city always draws **all** its flows |
| Event venues | rings on/off |
| Spread cities (schematic) | pushes each country's cities 2× apart for legibility (labelled as schematic). Off = true coordinates |

**Clicking:**
- **A city:** highlights its flows. The side panel shows legs in and out, travellers, units, events and check-ins. The evidence panel lists its **arrivals** or **departures** (toggle).
- **A line:** the evidence panel lists the trip or shipment IDs behind it, and the side panel shows the opposite direction.
- **A ring:** lists that city's events.
- **Switching Trips ↔ Shipments keeps the same city or line selected,** so one place can be compared on both measures.
- Click the empty map background to clear.

**How it's calculated:**
- `flowRows` gets the trips (or shipments) passing the filters.
- `aggregateFlows` groups them by (origin, destination): counts legs, sums units, and collects distinct travellers.
- D3's Mercator projection places the cities.

**Trace one number: Wrenford → Port Alder = 700 trip legs**
1. Map tab, Trips, full year. Click the thick line from **Wrenford** to **Port Alder**.
2. The side panel shows **700 trip legs, 689 distinct travellers**. The evidence Trips tab lists 700 rows: R00022, R00023, R00041 …
3. In code: `aggregateFlows` → the flow with origin L02 and destination L01 has `count = 700`.
4. Raw check (Git Bash): `awk -F, '$3=="L02" && $4=="L01"' Assignment-3-Dataset/data/trips.csv | wc -l` → **700**, and its first rows are R00022, R00023, R00041.

---

## 7 Network
**Owner: Hamza Farooq · `platform/js/network.js` (counting in `query.js`)**

**What it answers:** who sent messages to whom, between institutes (or units).

**How to read it (a direction-aware matrix):**
- **Each row = the sender's group, each column = the recipient's group.** The cell where they cross is the number of messages sent *from* the row *to* the column. A→B and B→A are two different cells, so direction is never lost.
- **Blue shade** = messages *between* different groups (darker = more).
- **Grey diagonal** = messages *inside* one group, shown as numbers only. They are about 81% of all messages and would wash out the colours.
- **Sent** (right) and **Received** (bottom) are totals per group, including the diagonal.
- Rows and columns are grouped by consortium (labels on the left).

**Why a matrix and not dots-and-arrows:** almost every pair of institutes exchanges messages. Arrows would mean 132 overlapping lines; the matrix shows every pair with an exact number.

**Controls:**
- **Institutes (12) / Units (24)** switches the level.
- **Hover a cell:** its count and the opposite direction.
- **Click a cell:** selects that directed relationship.
  - The **side panel** shows the message count, the opposite direction, distinct senders and recipients, the **top 5 senders and recipients by person ID** (the individual endpoints), and the topic split.
  - The **evidence panel** lists the messages.
  - The **timeline** redraws for that relationship.
- With nothing selected, the side panel lists the largest links between groups as buttons (also usable from the keyboard).

**How it's calculated:** `messageMatrix` goes through the messages in the date range and, for each one passing the filters, adds 1 to cell `[sender's group][recipient's group]`.

**Trace one number: Meridian Lab → Dispatch Exchange = 288**
1. Network tab, Institutes, full year. The Meridian Lab row × Dispatch Exchange column shows **288**; the cell the other way (Dispatch Exchange → Meridian Lab) shows **648**.
2. Click it: the side panel lists the top senders. The first is **A01**, a service account with 75 messages, so automated notices are part of this link.
3. Raw check: messages whose sender's unit belongs to I01 and recipient's unit to I10 = 288 (checked in `analysis/check_platform.mjs`).

---

## 8 Organization tree
**Owner: Hamza Farooq · `platform/js/tree.js` (counting in `query.js`)**

**What it answers:** how the organizations are structured, and who is on which project on a given date.

**How to read it:**
- **Consortium → institute → unit**, indented. Click ▸/▾ to open or close a branch (or use Expand all / Collapse).
- **People** = everyone whose unit is in the branch (service accounts excluded).
- **J01–J04** = **distinct people with an active membership on the snapshot date**.
- **Any** = people on *any* project, each counted once. Someone on two projects appears in both project columns, so the project columns add up to *more* than Any.
- Light bars compare rows at the same level.

**Controls:**
- **Project members active on** sets the snapshot date: a date picker, plus 1 Jan / 1 Jul / 31 Dec / End of selected dates.
- **Click a name:** filters every view to that branch. Buttons then offer **See its links in the Network**, **its people's trips on the Map** and **its messages**.
- **Click a project number:** filters to that project's members in that branch.
- **Click a column header (J01–J04):** filters to that project.
- Click again to clear.

**How it's calculated:** `projectSnapshot` marks everyone whose membership covers the snapshot day, then counts them per unit. Every person belongs to exactly one unit, so adding units gives exact distinct counts for institutes and consortia.

**Trace one number: J04 members on 31 Dec 2025 = 478**
1. Organization tree tab, snapshot **31 Dec**. The "All consortia" row, J04 column shows **478**; Any shows **2,816**.
2. Raw check: people in `memberships.csv` with project J04, start ≤ 2025-12-31 and (end blank or end > 2025-12-31) = 478 (checked in `analysis/check_platform.mjs`, and listed in the investigation plan).

---

## 9 Evidence records
**Owner: Usman Haroon · `platform/js/evidence.js`**

**What it shows:** the actual source rows behind the current filters and selection, with their **original IDs**.

| Tab | Columns | Date field |
|---|---|---|
| Messages | ID (M…), sent time, from, to (person ID + unit), topic, place mentioned, text | send time |
| Trips | ID (R…), traveller, from, to, departed, arrived, purpose | arrival (or departure) |
| Shipments | ID (S…), from, to, dispatched, received, purpose, units | receipt (or dispatch) |
| Events | ID (E…), venue, date, kind, status (the drill is flagged), check-ins | event date |

**Controls:**
- **Topic:** the same topic filter as the sidebar; it changes every view.
- **Search text:** narrows *this list only*. Case-insensitive, matched anywhere in the message.
- **Click an event:** lists its check-ins (person ID, unit, role). With an organization or project filter, the count shows "x of y".
- **Download CSV:** exports *every* matching row of the current tab, not just the 200 shown.
- **Show 200 more:** loads the next rows.

The tab counts are computed from exactly the rows listed, so they match the totals in the views. A banner shows the current selection, with **Clear selection**.

**How it's calculated:** `messagesInRange`, `tripsFiltered`, `shipmentsFiltered` and `eventsFiltered` in `query.js`. These are the same functions the views use.

**Trace one number: trip legs into Port Alder = 2,257**
1. Map tab, click **Port Alder**. The Trips tab shows **2,257** rows, by 2,163 distinct travellers.
2. Raw check (Git Bash): `awk -F, 'NR>1 && $4=="L01"' Assignment-3-Dataset/data/trips.csv | wc -l` → **2,257**.

---

## 10 Tab bar, light / dark, timing test
**Owner: Usman Haroon · `js/nav.js`, `js/theme.js`, `js/perf.js`**

- **Tab bar:** chooses the view between the timeline and the evidence panel. It stays at the top while scrolling. On the right it shows the active dates, period A, the number of active filters (hover to list them) and the selection, with **Records ↓** (jump to the evidence), × and **Reset**.
- **Auto / Light / Dark** (header): Auto follows the Windows setting; the choice is remembered. Colours that D3 draws (the network's blue scale) follow the choice too.
- **Timing test** (header): runs 16 typical interactions, times each one from the click until the screen has redrawn, and shows the results with the load times. Measured on our laptop: page ready in 0.62 s, interactions median 136 ms (`docs/performance.md`).

---

## 11 Data preparation
**Owner: Ali Bin Salman · `scripts/preprocess.py`**

Run once with `python scripts/preprocess.py` (about 5 seconds). It never edits the raw files.

1. **Checks every table:** expected columns; unique IDs; every ID that points to another table exists; allowed values; organization levels; every date inside 2025; arrival ≥ departure; receipt ≥ dispatch; quantity > 0; no overlapping memberships. **If anything fails, it lists the problems and writes nothing.**
2. **Converts every date to ISO** (`YYYY-MM-DD`). Our copy of the dataset uses `M/D/YYYY`, which is what an Excel re-save produces. Message times become seconds since 1970 (UTC).
3. **Combines** `conversations`, `tags` and `mentions` into one `messages.csv` (each message has one topic and at most one place). The small lookup tables go into `meta.json`.
4. **Shrinks the data:** 218,291 messages reuse only 7,313 distinct texts, so each text is stored once (31.6 MB → 11.3 MB).
5. **Records the release:** `manifest.json` has each raw file's SHA-256 fingerprint and row count. The dashboard compares its loaded rows with it ("✓ row counts match manifest").

---

## 12 Common questions

**Why does Q1 mean two things?**
In the sidebar, **Q1 = quarter 1** (Jan–Mar). In the Questions tab, the tabs say **Question 1** and **Question 2**.

**Why do the evidence counts sometimes differ from a view's total?**
A selection only narrows its own kind of record. A map city selects trips (or shipments), so the Messages tab still counts all messages. The tab bar names the current selection.

**Why are check-ins in the Questions tab lower than the events table?**
Comparisons use **confirmed** events only. The drill E047 (4 check-ins) is listed in the evidence panel but excluded from comparisons.

**Why rates instead of totals?**
Periods differ in length (H1 = 181 days, H2 = 184), and projects differ in size and membership dates. "Per day" and "per member per 30 days" make them comparable.

**Does a trip arriving near an event mean the person went to the event?**
No. It is a co-occurrence. The data records a check-in and a trip leg, not why someone travelled (see the limits in `docs/findings.md`).

**The page looks old after an update.**
Start it with `python serve.py`, which switches caching off, and press **Ctrl+Shift+R** once.
