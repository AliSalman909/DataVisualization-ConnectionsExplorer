# Steps

A record of what was done, in order, and how.

---

## Step 1: Understand the assignment and the data
**What:** Read the assignment PDF and `Data-dictionary.md`, then looked at all 13 CSV files to learn their columns, row counts and how they link to each other.

**How:**
- Ran a profiling pass over every table: blank values, duplicate IDs, broken links between tables, category values, date ranges and date formats.
- Result: the data is structurally clean, with no duplicates, no broken links and every date inside 2025.
- Two issues were found:
  - Trips, shipments, memberships and (later) events use `M/D/YYYY` dates instead of ISO `YYYY-MM-DD`, because the files had been re-saved in Excel.
  - The 12 service accounts (`A01`–`A12`) must be handled separately from the 24,000 people.

## Step 2: Choose the two questions and write the investigation plan
**What:** Picked two questions and wrote the plan the PDF asks for *before* building any charts. The plan is in `docs/investigation-plan.md`.
- **Q1:** Do the four projects differ in how active their members are, and does sharing a project make people message each other more?
- **Q2:** Do trips, shipments and events point to the same cities, and does that change between H1 and H2?

**How:**
- Explored candidate questions with quick Python scripts and kept the two that could be answered with a fair comparison and checked against source records.
- For each question the plan covers the PDF's five parts: the comparison, what gets counted (rows, date fields, denominators, joins), competing explanations, the dashboard steps, and how to test the result.
- Every number quoted in the plan can be reproduced with `python analysis/plan_checks.py "Assignment-3-Dataset/data"`.
- The required "decision that changed after exploring" is annotated in the plan: Q2 switched from one 24-city ranking to comparing hub and secondary cities separately, and by half-year.

## Step 3: Preprocess the data
**When:** After the questions and plan were finished, so the preprocessing prepares exactly what the questions and the required dashboard views need.

**What:** A script, `scripts/preprocess.py`, turns the raw CSVs into clean, compact files for the dashboard in `platform/data/`. The raw files are never modified.

**How:**
1. **Validate.** Check headers, unique IDs, links between tables, allowed values, org-tree levels, that every date falls in 2025, arrival ≥ departure, receipt ≥ dispatch, and positive quantities. If anything fails, the script lists the problems and writes nothing.
2. **Normalise dates.** Every date is converted to ISO `YYYY-MM-DD`. Input may be ISO or `M/D/YYYY`. Message timestamps become Unix seconds (UTC).
3. **Merge related tables.**
   - `conversations`, `tags` and `mentions` become one `messages.csv`, with topic and place mentioned as columns.
   - The small lookup tables (`countries`, `locations`, `organizations`, `projects`) go into `meta.json`.
4. **Add lookup columns.** Each person gets their institute and consortium. Each city gets its number of residents (service accounts excluded). Blank membership end dates become `2026-01-01`, flagged `ongoing = 1`.
5. **Shrink.** The 218,291 messages reuse only 7,313 distinct texts, so each text is stored once in `texts.json` and referenced by number. Output totals 11.3 MB, against 31.6 MB of raw files.
6. **Record the data release.** `manifest.json` stores a SHA-256 fingerprint and row count for every raw file, the date formats found, and the list of checks.

No rows are dropped or pre-totalled, so the dashboard's counts come from the same records it shows as evidence.

**Run:** `python scripts/preprocess.py` (about 5 seconds, standard Python only).

**Checked:**
- The output reproduces the plan's figures: Port Alder has 2,257 trip legs, and J04 sent 3,947 messages while its members were active.
- An ISO-dated copy of the data gives identical output.
- A deliberately broken copy is rejected, and nothing is written.

| Raw file | Where it ends up in `platform/data/` |
|---|---|
| conversations, tags, mentions | `messages.csv` + `texts.json` |
| countries, locations, organizations, projects | `meta.json` |
| people | `people.csv` (plus institute and consortium) |
| memberships | `memberships.csv` |
| trips, shipments, events, attendance | same name, ISO dates |

---

## Step 4: Build the dashboard (in progress)
**What:** A single web page in `platform/` (HTML + CSS + JavaScript with D3 v7). D3 is stored locally in `platform/vendor/`, so the dashboard works without internet. Each part lives in its own file so each group member can own and explain one.

**Run:**
```
cd platform
python -m http.server 8000
```
then open http://localhost:8000. A local server is needed because browsers block reading data files from a page opened by double-click.

### 4.1 Data loading and shared filters (`js/data.js`, `js/state.js`, `js/query.js`, `js/filters.js`)
- **Loading.** `data.js` fetches the preprocessed files. The 218,291 messages go into typed arrays (one array per column), and lookups are built: person → unit/institute/consortium, project memberships per person, and the first message of each day (messages are in time order, so a date range is one contiguous slice).
- **Integrity.** Loaded row counts are compared with `manifest.json`. The header shows "✓ row counts match manifest".
- **Shared state.** `state.js` holds every filter in one object. Views never call each other. They call `setState()`, and every view re-renders from the same state, so all numbers describe the same slice.
- **Filter rules.** `query.js` holds them all in one place, so a filter means the same in every view:
  - dates: messages by send time, trips by arrival, shipments by receipt, events by event date
  - account type and topic: messages only
  - organization: messages with either end in the branch, and trips and check-ins by its people
  - project: messages sent, trips made and check-ins by members while their membership is active
  - country and city type: trip and shipment destinations, and event venues
- **Sidebar.** `filters.js` provides date inputs, presets (Year, H1, H2, Q1–Q4, any month), account type, topic, organization (consortium → institute → unit), project, country, city type, the active selection, and Reset.

### 4.2 Timeline (`js/timeline.js`)
- Messages per day for the whole year, with people and service accounts in two panels on separate scales (about 560 vs 16 a day, so one axis would flatten the service line).
- Hovering shows a crosshair and tooltip with both values for that day.
- A toggle switches between daily values and a 7-day average.
- **Brushing** selects whole UTC days and sets the shared date range for every view.
- **Pin as period A** keeps a period; selecting period B shows both side by side as totals and **messages per day**, plus the % change, at the same filters. This is the "compare two periods" demo task.
- The table under the chart gives exact counts for the selected dates, computed from the daily counts.

### 4.3 Evidence panel (`js/evidence.js`)
- Tabs for messages, trips, shipments and events, each showing its count, unit and date field, with original IDs (M000001, R00001, S00001, E001).
- Messages: topic filter (shared with all views) and text search (this list only).
- Events: click a row to list its check-ins, with how many match the organization/project filters. The drill event is flagged.
- Each tab notes which filters do not apply to it (e.g. shipments record no person).
- Rows load 200 at a time. **Download CSV** exports every matching row for checking against the raw files.
- An empty state lists the active filters and offers Reset.

### Checks done
- `node --no-warnings analysis/check_platform.mjs` runs the dashboard's own loading and filter code in Node and compares 23 counts with values computed independently from the raw CSVs with pandas: totals, people vs service, 25–31 Aug, July, organization, topic, J01–J04 member messages, trips by city/country/tier/organization/project, shipment units, events and check-ins. **All 23 pass.**
- Rendered in headless Chrome in light and dark mode with no console errors. Tested pinning A = July vs B = August, the 7-day average, the organization filter with expanded event check-ins, and the empty state.
- Timing on this laptop: data load + parse about 0.2 s; one filter change recomputes in about 5 ms (before drawing).

**Found while building:** the service-account surge is exactly 25–31 August (966 messages a day, against about 16 normally), not spread over the month.

### 4.4 Geographical flow map (`js/map.js`)
**What:** Directed lines from logged origin to destination at the fictional city coordinates (D3 Mercator projection fitted to the 24 cities, with a 1° grid).
- The arrowhead marks the destination, and A→B and B→A curve to opposite sides so both directions stay readable.

**Controls:**
- **Show:** Trips or Shipments. These are separate modes with their own colour (violet / green), units and date fields, never combined into one weight.
- **Line weight:** trip legs or distinct travellers; equipment units or consignments.
- **Dated by:** arrival or departure (trips), receipt or dispatch (shipments). This also changes the evidence panel, and every label names the field in use.
- **Group by:** cities, or countries. In country view, circle area = volume that stays inside the country.
- **Lines drawn:** the N largest flows (default 40), via a slider.
- **Event venues:** dashed rings sized by check-ins in the date window.
- **Spread cities (schematic):** pushes each country's cities 2× further from its centre for legibility. Off by default, so the default map uses the true coordinates, and the legend says when the schematic view is on.

**Clutter rule (stated under the map):**
- Only the largest flows are drawn. With trips there are 536 city pairs, and the top 40 carry 64% of legs.
- The legend gives how many flows are drawn and what share they carry. Smaller flows stay in the evidence list.
- Selecting a city draws *all* of its flows.

**Linking:**
- **Click a city:** its flows are highlighted (others fade). A side panel shows legs in/out, distinct travellers, units received/dispatched, events and check-ins for the window. The evidence panel lists its arrivals or departures (toggle).
- **Click a line:** the evidence panel lists the trip or shipment IDs behind it, and the side panel compares it with the opposite direction.
- **Click a ring:** the evidence panel lists those events and check-ins.
- **Switching Trips ↔ Shipments keeps the same city or flow selected,** so the same place can be compared on both measures.
- The sidebar filters (dates, organization/project for travellers, country/city type for destinations) apply to the map. Clear selection is available in the map panel, the evidence banner and the sidebar.

**Checked:**
- The checker now has 34 counts, all passing. New ones cover the map's aggregation: Wrenford → Port Alder = 700 legs by 689 travellers, 536 city-level and 36 country-level trip flows, 3,672 legs within Orvessa, 1,138 units into Port Alder, 138 shipment flows, and the departure/dispatch date anchors.
- Rendered in light and dark mode: default view, Port Alder selected, switched to shipments (selection kept), country view, and spread view. The evidence panel shows 2,257 trip legs into Port Alder by 2,163 travellers, the same as the investigation plan.

### 4.5 Communication network (`js/network.js`)
**What:** A **direction-aware matrix**, one of the two forms the PDF allows. Each row is the sender's group and each column the recipient's, so A→B and B→A are separate cells and direction is never lost.
- **Institute level** (12×12) or **unit level** (24×24), grouped and separated by consortium.

**Why a matrix and not a node-link diagram:** almost every pair of institutes exchanges messages. A node-link diagram would need 132 overlapping arrows, while the matrix shows every directed pair at once, with exact counts.

**Encoding:**
- Colour (one-hue blue ramp) = messages *between* different groups.
- The diagonal (messages inside one group, 81% of all at institute level) is grey with numbers only, so it does not flatten the colour scale.
- Row "Sent" and column "Received" totals sit on the margins.

**Interaction:**
- **Hover a cell:** count and opposite-direction count.
- **Click a cell:** selects that directed relationship.
  - The side panel shows its message count, opposite direction, distinct senders and recipients, the top 5 of each with person IDs (the "individual endpoints"), and its topic split.
  - The **evidence panel lists its messages.**
  - The **timeline redraws for that relationship.**
- With no selection, the side panel shows the share of messages inside vs between groups and the six largest links between groups. Each link is a button, which also gives a keyboard route to the selection.

**Filters that apply:** dates (send time), account type, topic, organization (only rows and columns of the selected branch remain) and project.
- New shared filter for Q1: **"Only messages to fellow members of this project"** (sidebar, under Project). The sender must be an active member, and the recipient must be listed as a member of the same project in 2025. It applies to the timeline, network and evidence alike.

**Checked:**
- The checker now has 42 counts, all passing. New ones:
  - matrix cells: Meridian Lab → Dispatch Exchange 288; Dispatch Exchange → North Mere College 692; Dispatch Exchange Methods → Operations 4,031
  - messages inside one institute: 176,280; inside one unit: 133,372
  - all cells add up to 218,291
  - Q1 fellow-member counts: J02 416, J04 81
- Rendered at both levels, in light and dark mode. Checked a selected cell (side panel and evidence), and the organization + project filters (matrix total 866 = evidence count).

**Seen while building:**
- Dispatch Exchange's row is the darkest: it sends 590–690 messages to *every* other institute (others send about 250–320).
- On the Meridian Lab → Dispatch Exchange link, the top sender is service account A01 (75 of 288), so automated notices are part of some cross-institute links.

### 4.6 Organization tree (`js/tree.js`)
**What:** Consortium → institute → unit as an **indented, collapsible tree** built with `d3.hierarchy`, under a display-only "All consortia" root.
- Rows slide when a branch opens or closes (keyed D3 joins with transitions), and elbow lines connect parents to children.

**Columns:**
- **People:** everyone whose unit is in the branch; service accounts excluded and shown in the tooltip.
- **J01–J04:** **distinct people with an active membership on the snapshot date**.
- **Any:** people on any project, each counted once. A person on two projects appears in both project columns, so those columns add up to more than Any; the card says so.
- Light bars compare rows at the same level.
- Because each person belongs to exactly one unit, branch counts are exact sums of unit counts.

**Snapshot date:** a date picker plus 1 Jan / 1 Jul / 31 Dec / "End of selected dates". The date is shown in the column note.

**Linking:**
- **Click a name:** sets the shared Organization filter, so the network keeps only that branch's rows and columns, and the timeline, map (travellers) and evidence narrow too. The sidebar shows the same choice; click again to clear.
- **Click a project number:** sets Organization + Project, e.g. "J04 members in Dispatch Exchange".
- **Click a column header:** sets Project only.
- Choosing an organization in the sidebar opens its branch in the tree.

**Checked:**
- 6 new counts (48 total, all passing). On 31 Dec, J01/J02/J03/J04 = 971/1,053/552/478 and 2,816 on any project (the same as the investigation plan). Dispatch Exchange has 47 J04 members and 253 on any project. On 1 Aug: 3,031 on any project, 1,140 in J02.
- Rendered: default tree; Dispatch Exchange clicked (branch opens, row selected); its J04 number clicked (network shows only Dispatch Exchange links of J04 members: 866 messages = evidence count); snapshot moved to 1 Aug in dark mode.

### 4.7 Comparison panels (`js/compare.js`)
**What:** The "return to the comparison" views from the investigation plan, in one card with two tabs. Both recompute for the current dates and filters.

**Q1 · Projects:** a table of J01–J04 plus a **No project** baseline (people never listed on a project; service accounts excluded).
- **Msgs / member / 30 d:** messages sent while active ÷ days of active membership in the window × 30, so projects of different size and tenure compare fairly.
- **To fellow members:** share of members' messages whose recipient is on the same project, next to the **baseline** (share of no-project people's messages that reach that project's members) and the ratio between them.
- **Trip legs / member / 30 d** (by the chosen trip date) and distinct travellers.
- **Sensitivity switches** from the plan: exclude Meridian Lab + Dispatch Exchange staff; exclude people on 2+ projects.
- **With period A pinned on the timeline, every rate shows A under B,** e.g. H1 vs H2.
- **Clicking a row** sets the Project filter for every view.

**Q2 · Cities:** every city's **trip legs**, **equipment units** and **check-ins** in three aligned bar columns. Each has its own scale and unit, uses the map's colours, and the three are never added together.
- Above the bars: **Spearman rank agreement** between the measures (and for period A when pinned), and the share going to secondary cities.
- **All / Hubs / Secondary** switches (the same as City type in the sidebar) give the within-tier comparison.
- Sort by any measure; hover for shares, travellers and events.
- **Clicking a city selects it on the map** and lists its records in the evidence panel.

**Also fixed:** clicking the text label of a button group (e.g. "Show" on the map, "Account type" in the sidebar) used to press its first button. Those labels are now plain containers.

**Checked:**
- 13 new counts (61 total, all passing). **The panels reproduce every figure in the investigation plan:**
  - Q1 message rates 0.734 / 0.729 / 0.716 / 0.637 / 0.705
  - fellow shares 5.09 / 4.79 / 2.55 / 2.05% against baselines 4.61 / 4.68 / 2.61 / 1.94%
  - trip rates
  - the two sensitivity runs
  - J02 trips H1 → H2: 0.0481 → 0.0793
  - Q2 ρ: all cities 0.62 / 0.05 / 0.13; secondary cities 0.13 / 0.27 / 0.53; H1 0.59 (secondary 0.06); H2 0.41 (secondary −0.12)
  - 1,255 confirmed check-ins
- Rendered: Q1 default and with H1 pinned vs H2; Q2 all cities, and secondary cities with H1 pinned vs H2.

### 4.8 Polish and timing (`js/nav.js`, `js/perf.js`, `analysis/measure_timing.mjs`, `docs/performance.md`)
**Navigation:** a **sticky bar** at the top of the view column stays visible while scrolling. It has:
- jump links to every view;
- the active dates, pinned period A and number of active filters (hover to list them);
- the current selection, with **Show records ↓** and ×;
- Reset.

Cards leave room for the bar when jumped to.

**Timing test:** a **Timing test** button in the header runs 16 typical interactions (dates, A vs B, organization/project/topic filters, map modes, map and network selections, tree snapshot, comparison tab, text search, reset). It times each one from the change until the browser has painted, and shows the results with load times in a dialog ("Copy as text"). The user's view is restored afterwards.

**Measured in real time:** `node --no-warnings analysis/measure_timing.mjs` (with the server running) drives headless Chrome through the DevTools protocol, loads the page 3 times with the cache disabled, and reports medians:
- page ready in **0.62 s**;
- interactions: median **136 ms**, slowest **250 ms**.

Device, method and the full table are in `docs/performance.md`.

**Reviewed:**
- the whole page at 1440 px in light mode, and at 1000 px (single column) in dark mode;
- the timing dialog;
- the sticky bar with dates, period A and a filter active.

No console errors.

### 4.9 Code review and bug fixes
**How:** two complementary passes.
1. **Independent review:** a separate reviewer read every file without the author's assumptions.
2. **Browser smoke test:** `analysis/ui_smoke_test.mjs` (new) drives the running page in headless Chrome. It covers edge cases (single day, last day, empty results, filters that clash with selections, mode/level switches with selections active, real mouse drags on the brush, resize to 900 px, dark mode, keyboard, the timing test). After each one it checks that there are no JavaScript errors and that the views agree: timeline total = network total = evidence messages; map panel = evidence trips/shipments.

**Fixed:**
| Problem | Fix |
|---|---|
| Q1 table could show "NaN×" (e.g. J03 in January, before it starts) | Ratio shown only when it is a real number |
| Q1 rate bars were all the same length (capped) | Fixed-width track with a proportional fill |
| "Only messages to fellow members" stayed on after the project was cleared from the tree/table, then re-applied to the next project | Clearing the project anywhere clears it (in `setState`) |
| Map event rings counted the drill and ignored organization/project filters, unlike the Q2 chart | Same rule as Q2: confirmed events, check-ins narrowed by the filters |
| Clicking the already-active map/network level button cleared the selection | No-op when the level does not change |
| Timeline said "Showing: selection: Trip legs into …" though it only applies message selections | Timeline lists only message selections; it no longer recounts for map selections |
| Evidence rescanned 218k messages and lost "show more" on unrelated changes (map slider, tree snapshot, network level) | Recomputes only when a key that changes its rows changes |
| Switching map mode moved the evidence tab even with a network or event selection active | Tab moves only for map selections, or when nothing is selected |
| A search typed just before Reset came back 200 ms later | Reset cancels pending input (reset counter); continued typing is never overwritten |
| Custom controls answered Enter only; tree ▸/▾ not focusable; no focus style on map lines | Enter and Space everywhere; toggles focusable with labels; focus returns to the same control after the tree redraws; visible focus on lines |
| Typing a start date after the end swapped the two | The other end moves along (at least one day) |
| CSV export: `\r` not quoted; text starting with = + − @ could run as a spreadsheet formula | Quoted, and such cells prefixed with ' |
| Legend could repeat the same width sample (1, 1, 1) | Duplicates removed |
| Typed arrays have fixed capacities (16-bit texts/accounts, ≤64 cities) | Exceeding them is reported in the header's integrity badge |
| Overlapping memberships for the same person and project would double-count member-days | `preprocess.py` now rejects them (tested with an injected overlap) |

**Result:** smoke test 46/46 (34 scenarios), 0 JavaScript errors; data checks 61/61. The network cells and the brush are still mouse-only. Keyboard users reach the same selections through the network side panel's link buttons and the sidebar date inputs and presets.

### 4.10 Readability, navigation and light mode (after testing it ourselves)
**Why:** the long single page felt cluttered, the questions were easy to miss, and an old cached copy of the code kept showing after updates.

**Changes:**
- **Layout:**
  - The timeline stays on top (it sets the dates).
  - A sticky **tab bar** (Questions | Map | Network | Organization tree) shows one view at a time.
  - The **evidence records** stay at the bottom.
  - Filters and selections carry across tabs. The page shrank from about 5,500 px to about 2,000 px.
- **Questions visible:** the "Investigation questions" tab (first, shown by default) prints each question in full in a highlighted box above its comparison. The tabs are named "Question 1 · Projects" and "Question 2 · Cities", so they are no longer confused with the Q1–Q4 quarter buttons. The date buttons have tooltips (H = half year, Q = quarter).
- **Less text on screen:**
  - Each card keeps one key line (what marks mean, units, date field) and folds the rest under **How to read this**, which stays open across redraws once opened.
  - The sidebar has collapsible groups. Places is folded until used; Active selection appears only when something is selected. Reset all sits next to the title.
- **Navigation between linked views:**
  - Selecting a branch in the tree offers buttons to its links in the Network, its people's trips on the Map, and its messages.
  - Clicking a city in Question 2 opens the Map with that city selected.
- **Light mode:** an **Auto / Light / Dark** switch in the header, remembered between visits, and applied before the page draws (no flash). The network's colour ramp follows the chosen theme, not just the system setting.
- **`platform/serve.py`:** serves the dashboard with caching off and opens the browser, so a normal refresh always shows the current version. README and findings now start with `python serve.py`.

**Checked:**
- Smoke test 34/34 scenarios, 0 JavaScript errors.
- Data checks 61/61.
- Screenshots in Light mode on a dark system, and in Dark mode.
- Figures in `docs/figures/` regenerated.

## Step 5: Answer the two questions with the platform
**What:** The two findings are in `docs/findings.md`. Each gives the platform state (filters and selections, with the click path), the counts and rates, figures, source record IDs, a check of a displayed number against raw rows, the alternative interpretation, the limits, and a verdict.

**How:**
1. Set each state in the dashboard and read the comparison panels, map, network and evidence panel.
2. **`analysis/findings_checks.py`** recomputes every quoted number and sample ID from the raw CSVs with pandas, independently of the platform code. That includes the follow-up checks the plan asked for: J04's role mix and both halves; J02's distinct travellers, months, purposes and destinations; links to the four confirmed clinics; Port Alder's origins; travellers' home cities; and matching check-ins to trips.
3. **`analysis/capture_figures.mjs`** puts the running platform into each finding's exact state and saves the screenshots in `docs/figures/` (7 figures).
4. **Displayed numbers checked against raw rows:** `awk` on `trips.csv` gives 700 legs Wrenford → Port Alder and 2,257 into Port Alder. The first rows, R00022, R00023 and R00041, match the evidence panel.

**Finding 1 (Q1):** sharing a project does **not** make people message each other more.
- Fellow-member shares equal the no-project baseline (0.98–1.10×), and 92.6% of J04's fellow-member messages stay inside the sender's institute.
- **J02 Field Clinics members travelled 65% more in H2** (0.0481 → 0.0793 legs per member per 30 days; baseline flat). The increase is spread over twice as many travellers, peaks Sep–Nov, and co-occurs with the four autumn clinics: 159 of 213 clinic check-ins are by J02 members.
- J04's lower message rate holds after the institute and role checks; its cause is unknown.
- Uses memberships, messages, trips, events and attendance.

**Finding 2 (Q2):** trips, shipments and events rank cities differently.
- ρ(legs, units) = 0.62 across all cities but 0.13 within secondary cities, falling to −0.12 in H2.
- Port Alder leads trips and units but hosts no events. Wrenford leads check-ins.
- 91% of Port Alder's trip legs come from three nearby cities in the same country.
- **Alternative interpretation:** this may be a recording pattern in a sparse leg ledger, not more activity. Only 3.8% of legs start at the traveller's home, and only 15% of those travellers live in Orvessa.
- **Limit:** only 2 of 1,042 non-clinic check-ins have a matching trip.

## Step 6: README and contributions
**What:** `README.md` at the project root is the entry point for the submission.

**How:** it collects what the brief asks the submission to include:
- **Exact start instructions** (`cd platform`, `python -m http.server 8000`) and how to rebuild the data.
- **The data release:** row counts, SHA-256 fingerprints from `manifest.json`, and the date-format note.
- **A demo guide** for the instructor's three live tests, plus a table of views, measures and date fields.
- **Links** to the investigation plan and findings.
- **The verification commands** and their results.
- **The performance summary** (device and timings).
- **The project layout.**
- **Each member's contribution:** owned files, plus the one measure or interaction each member traces end to end in the demo.
- **An AI-assistance note**, and known limitations.

**Team:** Usman Haroon (22i-1177), Ali Bin Salman (22i-0894), Hamza Farooq (22i-0912).

## Next
Before submitting:
- Confirm the contribution split matches who did what.
- Each member rehearses their trace.
- Run the three live tests once.
- Zip the project (or tag a commit).
