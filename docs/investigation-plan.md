# Investigation plan: Global Connections Explorer

FDV Assignment 3 · 2025 archive (24,000 people, 12 service accounts, 218,291 messages)

This plan was written before building the dashboard, after inspecting the CSVs. Figures marked *(exploration)* come from `analysis/plan_checks.py`. They will be re-checked in the finished platform and reported as findings separately.

**Conventions for both questions**
- All dates are UTC. The observation window is [2025-01-01, 2026-01-01).
- The supplied CSVs mix ISO dates (`2025-04-12`) and M/D/YYYY dates (`4/12/2025`). Preprocessing converts every date to ISO.
- Membership `start` is inclusive and `end` is exclusive. A blank `end` means ongoing to 2026-01-01.
- Periods for comparison: **H1** = 1 Jan – 30 Jun (181 days) and **H2** = 1 Jul – 31 Dec (184 days). The lengths differ, so every period comparison uses a rate.
- The 12 service accounts are excluded from people-based counts and shown separately wherever messages are counted. None of them is a project member.

---

## Q1: Do the four projects differ in how active their members are, and does sharing a project make people message each other more?

### 1. Hunch → comparison
**Hunch:** Project teams are where collaboration happens, so project members should be more active and should message fellow members more than other people.

**Comparison:** The four projects (J01 Shared Bench, J02 Field Clinics, J03 Repair Methods, J04 Inventory Review) against each other and against a **baseline of the 20,969 people on no project**. Each is measured over the full year and over H1 vs H2.

**Two possible outcomes:**
- (a) Projects differ from each other and from the baseline, and members message fellow members **more than chance**.
- (b) Project members behave like everyone else: any difference disappears once rates are compared like with like.

### 2. What gets counted

| Measure | Row counted | Date field | Denominator |
|---|---|---|---|
| Message rate | `conversations` row whose `sender_id` is a member, sent while their membership was active | `timestamp` | Member-days of active membership → **messages per member per 30 days** |
| Fellow-member share | Of those messages, the share whose `recipient_id` is a member of the same project (anyone listed in 2025) | `timestamp` | All of the members' messages |
| Chance baseline for that share | Non-members' messages whose recipient is a member of that project | `timestamp` | All non-member messages |
| Travel rate | `trips` leg whose `person_id` is a member, arriving while the membership was active | `arrive` | Member-days → **legs per member per 30 days**; also **distinct travellers** |
| Membership size (org tree) | Distinct `person_id` active on the snapshot date | snapshot date (default 2025-12-31) | — |

**Tables and join keys:**
- `memberships.person_id` → `conversations.sender_id` / `recipient_id`, `trips.person_id`, `people.person_id`
- `people.unit_id` → `organizations.org_id` (unit → institute → consortium via `parent_id`)

**Overlap:** 274 people are on 2+ projects. They are counted in each project they belong to (a union per project), and we disclose this. A sensitivity check excludes them.

**Why rates, not totals:** Membership sizes differ (520–1,140), and membership dates differ. 210 people joined J02 on 1 Jul, and 255 people left projects on 1 Oct. Raw totals would mostly reflect team size and tenure.

### 3. Competing explanations
1. **Institute mix, not project.** Meridian Lab (I01) and Dispatch Exchange (I10) staff send about 1.8× and 2.8× more messages per person than other institutes. A project with more of their staff would look busier for that reason alone.
   - *Check:* Recompute each project's rate without I01/I10 members.
   - *Changes our mind if:* The project ranking flips or the gaps close.
2. **Shared institute, not shared project.** 85% of people's messages stay inside the sender's institute, so co-workers could explain fellow-member messages.
   - *Check:* Compare the fellow-member share with the non-member baseline, which has the same institute structure.
   - *Changes our mind if:* The fellow-member share is clearly above the baseline (≥ 1.25×).
3. **A few heavy travellers.** One project's higher travel rate could come from a handful of people.
   - *Check:* Compare distinct travellers with legs, and look at the trip list in the evidence panel.
4. **Timing.** A full-year rate can hide a change in one half of the year.
   - *Check:* H1 vs H2 rates for every project.

### 4. Views and controls
1. **Overview, org tree:** Each consortium → institute → unit branch shows its project affiliations as distinct active members on a chosen **snapshot date**. A **project comparison table** stays visible and lists, for J01–J04 and non-members, messages/member/30 d, fellow-member share against the baseline, and legs/member/30 d.
2. **Select:** Choose a project (e.g. J04) in the sidebar or tree. The scope becomes "members, while active." Optional toggle: exclude I01/I10, and exclude multi-project people.
3. **Linked updates:**
   - The **communication network** shows institute-level directed edges for the selected members' messages, with a toggle for "to fellow members only."
   - The **timeline** shows their messages per day, with people and service accounts separate.
   - The **map (trip mode)** shows their legs.
4. **Period:** Brush H1, then H2 on the timeline. The project and measure stay fixed, and the table shows the rate for the active dates.
5. **Source records:**
   - Clicking a network edge lists its messages (ID, UTC time, sender, recipient, topic, text) with topic filter and text search.
   - Clicking a map flow lists trip IDs.
6. **Return:** A "clear project" chip and a global **Reset** restore all four projects and the baseline.

### 5. Test the interpretation
*(exploration)*

| | Msgs/member/30 d | Excl. I01/I10 | To fellow members (baseline) | Legs/member/30 d (H1 → H2) |
|---|---|---|---|---|
| J01 | 0.734 | 0.623 | 5.09% (4.61%) | 0.047 → 0.052 |
| J02 | 0.729 | 0.586 | 4.79% (4.68%) | **0.048 → 0.079** |
| J03 | 0.716 | 0.603 | 2.55% (2.61%) | 0.046 → 0.038 |
| J04 | **0.637** | **0.480** | 2.05% (1.94%) | 0.043 → 0.045 |
| No project | 0.705 | 0.579 | — | 0.046 (full year) |

- **Fellow-member messaging** matches the chance baseline for every project (0.98× to 1.10× the baseline). The difference disappears.
- **J04's lower message rate holds** after removing I01/I10 (0.48 vs 0.58–0.62), even though J04 has the *largest* I01/I10 share (21%). So the institute mix does not explain it. The next check is role mix.
- **J02's travel rate rises in H2 only.** The other projects stay flat. The next check is whether the increase is spread across many members.
- **Number to verify against source rows:** J04 = **3,947** messages. These are the `conversations` rows whose `sender_id` is one of the 520 J04 members, with `timestamp` inside that member's [start, end).
- **What stays uncertain:** Messages and trips carry no project ID. "Activity by members while active" is not the same as "work on the project." The archive is partial.

---

## Q2: Do trips, shipments and events point to the same cities, and does that change between H1 and H2?

### 1. Hunch → comparison
**Hunch:** The cities that receive the most travellers should also receive the most equipment and host the most events. One "busiest city" should show up on every measure.

**Comparison:**
- All **24 cities** ranked on three measures over the same dates.
- Hub (6) vs secondary (18) cities.
- **H1 vs H2.**
- A country grouping as a cross-check.

**Two possible outcomes:**
- (a) The same cities lead on all three measures, so the measures agree.
- (b) Different cities lead on each, so the measures disagree and we report what each one says.

### 2. What gets counted

| Measure | Row counted | Date field | Unit label |
|---|---|---|---|
| Travel | `trips` leg with `destination_id` = city | `arrive` | **trip legs**; also **distinct travellers** |
| Equipment | `shipments` row with `destination_id` = city | `receipt` | **consignments** and **equipment units** (sum of `quantity`) |
| Events | `events` row with `location_id` = city, `status = confirmed` | `date` | **events** and **check-ins** (rows in `attendance`) |

**Tables and join keys:**
- `trips.destination_id`, `shipments.destination_id` and `events.location_id` → `locations.location_id` → `countries.country_id`
- `attendance.event_id` → `events.event_id`

**Denominators:**
- Residents per city (`people.home_id`, service accounts excluded): 966–1,030. Rates per 1,000 residents are therefore available, but city size cannot drive the differences.
- Each measure is also shown as a **city's share of the network total** for the window.
- Unequal windows use per-day rates.

**Never combined:** The three measures are shown side by side, never added into one score. Agreement is measured by comparing **ranks** (Spearman ρ and top-5 overlap).

**Drill:** Drill event E047 (4 check-ins) is excluded from the event counts and shown separately.

### 3. Competing explanations
1. **City size.** Bigger cities might simply get more of everything.
   - *Check:* Residents per city. They are nearly equal, so this is ruled out but still displayed.
2. **Hub structure.** All 2,250 shipments are dispatched from the six hubs, and each hub draws 70–91% of its arrivals from its own country. Agreement across all 24 cities could reflect only "hubs vs secondary cities."
   - *Check:* Ranks within the 18 secondary cities.
   - *Changes our mind if:* Trips and units still agree there (ρ ≥ 0.6).
3. **A local shuttle behind the top city.** A city could top the trip ranking because of many short local legs rather than network-wide draw.
   - *Check:* Arrivals by origin on the map, and distinct travellers vs legs.
   - *Changes our mind if:* The top city's arrivals come from many countries.
4. **Change over time.** A full-year ranking could hide a shift during the year.
   - *Check:* H1 vs H2 shares and ranks.
5. **Sparse events.** There are 46 confirmed events, 0–4 per city, so event ranks have many ties.
   - *Check:* Use check-ins alongside the event count, and avoid reading small rank gaps.

### 4. Views and controls
1. **Overview:**
   - The **flow map** in **trip mode** at city detail. Line width = trip legs, dated by arrival, with arrowheads for direction.
   - A **city comparison chart**: each city's share of legs, units and check-ins in three aligned columns, coloured hub/secondary.
2. **Select period:** Brush H1 on the timeline. The map, comparison chart and city card update, and each label states its date field (arrival / receipt / event date).
3. **Switch measure:** Toggle the map to **shipment mode** (equipment units by receipt date). The date window and city selection stay in place. Event venues appear as a separate marker layer sized by check-ins.
4. **Select a city** (e.g. Port Alder):
   - Its incoming and outgoing flows are highlighted.
   - A city card shows legs, travellers, consignments, units, events and check-ins for the window.
   - Clicking a flow (e.g. Wrenford → Port Alder) lists its **trip IDs** or **shipment IDs** in the evidence panel.
   - Clicking an event marker lists the event and its check-ins.
5. **Group and filter:** A tier filter (hub / secondary) runs the within-tier comparison. A country toggle switches the map to country grouping.
6. **Return:** A "clear city" chip and a global **Reset** restore the 24-city comparison for the current dates.

### 5. Test the interpretation
*(exploration)*

| | Legs ~ units (ρ) | Legs ~ check-ins (ρ) | Secondary share: legs / units / check-ins |
|---|---|---|---|
| Full year, all 24 cities | 0.62 | 0.05 | 44.5% / 48.7% / 79.5% |
| Full year, 18 secondary cities | **0.13** | 0.27 | — |
| H1 | 0.59 (secondary only: 0.06) | — | 33.6% / 26.4% / 76.9% |
| H2 | 0.41 (secondary only: −0.12) | — | 54.8% / 69.4% / 82.4% |

- **Trips and shipments agree only at the hub vs secondary level.** Within the secondary cities, the agreement disappears.
- **Events point elsewhere.** 36 of 46 confirmed events are in secondary cities. Port Alder and Southpoint host none.
- **Port Alder leads trip legs (2,257), but the lead is a local shuttle.** 2,045 of those legs come from Wrenford, Greywick and Stonebay, which each send about 1,250 legs against 342–615 for other secondary cities. Only 212 legs come from elsewhere, the fewest of any hub.
- **The agreement weakens in H2,** as legs and units shift toward secondary cities at different speeds.
- **Number to verify against source rows:** Port Alder = **2,257** trip legs, i.e. rows of `trips.csv` with `destination_id = L01` across the full year. Of these, 2,045 have `origin_id` L02, L03 or L04.
- **What stays uncertain:**
  - A trip is one leg in a sparse ledger. Only 3.8% of legs start at the traveller's home city, so itineraries cannot be reconstructed.
  - Shipments record no carrier.
  - For the 42 non-clinic events, only **2 of 1,042** check-ins have a matching trip within ±7 days. How most attendees reached those events is not recorded.

---

## Annotated decision: what changed after exploring the data

**Before:** For Q2 we planned to rank all 24 cities once on each measure and read a high correlation as "trips and shipments point to the same cities."

**What exploration showed:**
- The full-year ρ between trip legs and equipment units is 0.62, which looks like agreement.
- Every shipment is dispatched from a hub, and hubs receive most of their own country's travel.
- Within the 18 secondary cities, ρ drops to 0.13, and in H2 it turns negative.
- The apparent agreement was the hub vs secondary structure, not cities behaving alike.

**Decision:** Compare cities **within tier** and **by half-year**, show each measure as a share side by side, and add a **tier filter** and a **city comparison chart** to the platform. Without that change the dashboard would have supported a conclusion the data does not hold.

---

## What the finished platform must let us do (from both plans)
- Set a UTC date window by brushing, and switch between H1 and H2 while keeping the same group and measure.
- Filter by project (members while active), institute, tier and country. Exclude institutes or multi-project people for sensitivity checks.
- Show project affiliation in the org tree, counted as distinct people on a stated snapshot date.
- Keep a project comparison table and a city comparison chart visible as the "return to comparison" views.
- Switch the map between trips (legs or travellers, by arrival) and shipments (consignments or units, by receipt), with event venues as a separate layer.
- Reach the source rows from every aggregate: message IDs and text from a network edge, trip or shipment IDs from a map flow, and event plus check-ins from an event marker.
- Provide clear and reset controls, plus an explicit empty state when a filter leaves nothing to show.

## Reproducing the figures
```
python analysis/plan_checks.py "<dataset folder>/data"
```
