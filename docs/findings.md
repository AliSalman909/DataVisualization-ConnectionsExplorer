# Findings: Global Connections Explorer

Two findings from the platform, one for each question in `docs/investigation-plan.md`. Every number below:
- is shown by the platform in the state described;
- is checked by `node --no-warnings analysis/check_platform.mjs`, which runs the platform's own code;
- is recomputed independently from the raw CSVs by `python analysis/findings_checks.py "Assignment-3-Dataset/data"`.

The figures in `docs/figures/` are screenshots of those exact states, produced by `node --no-warnings analysis/capture_figures.mjs`.

**Conventions:**
- All dates are UTC. **H1** = 1 Jan – 30 Jun 2025 (181 days); **H2** = 1 Jul – 31 Dec 2025 (184 days).
- Trips are dated by **arrival**, shipments by **receipt**, events by **event date**, messages by **send time**.
- "Per member per 30 d" = count ÷ days of active membership in the window × 30.
- **To start:** `cd platform`, then `python serve.py` (opens http://localhost:8000). The views sit in tabs under the timeline (**Questions, Map, Network, Organization tree**); "on the map" means the Map tab, and so on. **Reset all** in the sidebar returns to the overview.

---

## Finding 1 (Q1): Sharing a project does not make people message each other more. Field Clinics (J02) members travelled about 65% more in H2, mostly around the autumn clinics.

**Sources used:** memberships, messages, trips, events + attendance.

### What the platform shows
**State:** no filters.
1. In the sidebar, choose the **H1** preset.
2. On the timeline, click **Pin dates as period A**.
3. Choose the **H2** preset.
4. Open **Investigation questions → Question 1 · Projects**.

![Q1 comparison, H1 (A) vs H2 (B)](figures/f1-projects-h1-vs-h2.png)

Full year (H1 → H2 in brackets):

| | Msgs / member / 30 d | To fellow members (no-project baseline) | Trip legs / member / 30 d |
|---|---|---|---|
| J01 Shared Bench | 0.734 | 5.09% (4.61%) · 1.10× | 0.0495 (0.047 → 0.052) |
| **J02 Field Clinics** | 0.729 | 4.79% (4.68%) · 1.02× | **0.0657 (0.0481 → 0.0793)** |
| J03 Repair Methods | 0.716 | 2.55% (2.61%) · 0.98× | 0.0414 (0.046 → 0.038) |
| **J04 Inventory Review** | **0.637** | 2.05% (1.94%) · 1.06× | 0.0439 (0.043 → 0.045) |
| No project (20,969 people) | 0.705 | — | 0.0459 (0.0455 → 0.0464) |

### Reading
1. **The fellow-member difference disappears.**
   - Each project's members send 2.1–5.1% of their messages to fellow members. That is the same share that people on *no* project send to those members (ratio 0.98–1.10×).
   - The shares differ between projects only because the projects differ in size.
   - **Network view, project J04 + "Only messages to fellow members"** (figure below): 75 of J04's 81 fellow-member messages (92.6%) stay inside the sender's own institute. They are messages to co-workers who happen to share a project, which is the competing explanation named in the plan.
2. **J02's travel increase holds.**
   - J02's trip rate rose from 0.0481 to 0.0793 legs per member per 30 days (+65%). The no-project baseline was flat (0.0455 → 0.0464), and J01, J03 and J04 changed little.
   - It is not a few heavy travellers: distinct J02 travellers doubled from 214 to 427.
   - It peaks in September–November (98, 132, 123 legs).
   - H2 legs are mostly clinic trips (347 of 533) to secondary cities (368 of 533).
3. **J04's lower message rate holds, but its cause is unknown.**
   - J04 members send 0.637 messages per member per 30 days against 0.705–0.734 elsewhere, in both halves (0.638 and 0.635).
   - Excluding Meridian Lab and Dispatch Exchange staff (sensitivity switch) widens the gap: 0.480 against 0.579–0.623. J04 actually has the *largest* share of staff from those two institutes, so the institute mix does not explain it.
   - Role does not explain it either: J04's role mix matches the other projects, and every role sends 8.2–8.6 messages per person per year.

![J04 members, messages to fellow members only](figures/f1-j04-fellow-network.png)

### Cross-source check: J02 and the autumn clinics
**State:** dates **1 Sep – 30 Nov 2025**, **Project = J02 Field Clinics**. The map shows trips; turn on **Event venues**.
- J02 members' legs in this window: 353, by 300 travellers. Long flows cross countries into the clinic venues Old Orchard, Rosethorn and Ashmill.
- The confirmed clinics are **E043** Wrenford (17 Sep), **E044** Rosethorn (8 Oct), **E045** Ashmill (22 Oct) and **E046** Old Orchard (12 Nov). Of their **213** check-ins, **159** are by active J02 members.
- **160** of J02's 533 H2 legs arrive at a clinic city within 7 days of that city's clinic. In **157** of those, the traveller also checked in at the clinic.
  - Sample trip IDs: R09336, R09348, R09349, R09350.
  - To see the records, open **Evidence → Events** and click E045 to list its check-ins; **Evidence → Trips** lists the legs.

![J02 members' trips, 1 Sep – 30 Nov](figures/f1-j02-trips-sep-nov.png)

### Source records
- **Fellow-member messages:**
  - J04: 81, e.g. **M000639, M002574, M003141**.
  - J02: 416, e.g. **M008445, M008621, M008851**.
  - To reproduce: Project = J04, tick "Only messages to fellow members"; Evidence → Messages → **Download CSV**.
- **J02 member messages while active:** 8,676. **J04:** 3,947.
- **Check against source rows:** "J04 = 3,947 messages" counts `conversations.csv` rows whose `sender_id` is one of the 520 J04 members in `memberships.csv`, with `timestamp` inside that member's [start, end). `analysis/findings_checks.py` recomputes it from the raw files and gets 3,947.

### Alternative interpretation and limits
- **A trip arriving near a clinic is co-occurrence, not motive.** The data cannot say J02 members travelled *because of* the project or the clinics. Messages and trips carry no project ID.
- **Removing every leg within 7 days of a clinic still leaves J02's H2 rate at 0.0555**, above its H1 rate of 0.0481. Part of the increase is the network-wide shift of clinic travel to secondary cities (Finding 2), not the clinic weeks alone.
- **Membership changed during the year:** 210 people joined J02 on 1 Jul, and 255 people left projects on 1 Oct. Rates per active member-day handle this, but a member's travel outside their membership window is not counted for the project.
- **"Fellow member" means listed on the same project at any time in 2025.** Restricting to members active on the same day would lower the shares slightly. It would not change the comparison with the baseline, which uses the same definition.

**Verdict:**
- Fellow-member effect: **disappears**.
- J02 travel increase: **holds**; its link to the clinics is supported, but motive is uncertain.
- J04's lower messaging: **holds, cause unknown**.

---

## Finding 2 (Q2): Trips, shipments and events do not point to the same cities. The apparent agreement is the hub/secondary split, and Port Alder's lead in trips is a local shuttle.

**Sources used:** trips, shipments, events + attendance, people (residents).

### What the platform shows
**State:** no filters, full year. Open **Investigation questions → Question 2 · Cities**.

![Q2 city comparison, all cities, 2025](figures/f2-cities-all.png)

| City | Trip legs in | Equipment units in | Check-ins (confirmed events) |
|---|---|---|---|
| Port Alder (hub) | **2,257** (1st) | **1,138** (1st) | **0** (no events) |
| Crown Quay (hub) | 1,218 | 853 | 120 |
| Wrenford (secondary) | 604 | 300 | **151** (1st) |
| Southpoint (hub) | 959 | 907 | 0 (no events) |

**Rank agreement (Spearman ρ):**

| Cities compared | Legs ~ units | Legs ~ check-ins | Units ~ check-ins |
|---|---|---|---|
| All 24 cities | 0.62 | 0.05 | 0.13 |
| 18 secondary cities (Cities → **Secondary**) | **0.13** | 0.27 | 0.53 |

Residents per city are 966–1,030, so city size does not drive any of this.

### Reading
1. **The measures disagree.**
   - Trips and shipments seem to agree across all 24 cities (ρ 0.62), but only because the six hubs lead on both. Every shipment is dispatched from a hub, and each hub receives most of its own country's travel.
   - Within the 18 secondary cities, the agreement disappears (ρ 0.13).
   - Events point elsewhere: 36 of 46 confirmed events are in secondary cities. Port Alder and Southpoint host none, and the top city for check-ins (Wrenford: E042, E005, E043, E029) is eighth for trips.
2. **The agreement weakens over the year.**
   - **State:** H1 pinned as A, H2 selected, Cities → Secondary (figure below).
   - Secondary cities' share of legs rose from 33.6% to 54.8%, and of units from 26.4% to 69.4%. They moved at different speeds.
   - Across all cities ρ(legs, units) fell from 0.59 to 0.41; within secondary cities, from 0.06 to −0.12.
3. **Port Alder's trip lead is a local shuttle.**
   - **State:** click Port Alder on the map (trips).
   - 2,045 of its 2,257 legs (91%) come from Wrenford (700), Greywick (681) and Stonebay (664), the three small cities in the same country.
   - Only **212** legs come from anywhere else, the fewest of any hub.
   - Each of those three cities sends about 1,250 legs, against 342–615 for every other secondary city.

![Secondary cities, H1 (A) vs H2 (B)](figures/f2-cities-secondary-h1-vs-h2.png)

![Trip legs into Port Alder](figures/f2-port-alder-trips.png)

### Source records
- **Wrenford → Port Alder:** click the line on the map; the evidence panel lists **700 legs by 689 travellers**, e.g. **R00022, R00023, R00041**.
- **Shipments into Port Alder:** select Port Alder, switch the map to Shipments (the selection carries over); the evidence panel lists **206 consignments / 1,138 units**, e.g. **S00002, S00008, S00011**.
- **Wrenford's check-ins:** click Wrenford's dashed event ring on the map. The evidence panel lists E042 (37), E005 (44), E043 (57) and E029 (13) = 151; click an event to see its check-ins.

![Evidence behind the Wrenford → Port Alder flow](figures/f2-wrenford-port-alder-evidence.png)

**Check against source rows:** run on the raw file (Git Bash or any shell with awk):
```
awk -F, '$3=="L02" && $4=="L01"' Assignment-3-Dataset/data/trips.csv | wc -l      # 700, as displayed
awk -F, 'NR>1 && $4=="L01"'      Assignment-3-Dataset/data/trips.csv | wc -l      # 2257, as displayed
```
The first three rows (R00022, R00023, R00041) match the first rows of the evidence panel.

### Alternative interpretation and limits
- **The Orvessa shuttle may be a recording pattern, not more activity.** A trip is one logged leg in a sparse ledger, not a journey.
  - Only 3.8% of legs start at the traveller's home city.
  - Only 15% of the Wrenford → Port Alder travellers live in Orvessa.
  - Port Alder's lead therefore says where legs were *logged* between nearby cities. It does not say Orvessa's people are more active, nor that Port Alder draws people from across the network.
  - The data cannot separate "more short trips happened" from "short trips were logged more completely in Orvessa".
- **Attendance and travel are almost unconnected outside clinics.** For the 42 confirmed non-clinic events, only **2 of 1,042** check-ins have a matching trip into the venue within 7 days; for the clinics, 163 of 213 do. How most event attendees arrived is not recorded, so check-ins cannot be read as visitors from elsewhere.
- **Events are sparse:** 0–4 per city, with ties in the ranks. The drill (E047, 4 check-ins) is excluded.
- **Shipments record no carrier,** so equipment flows cannot be tied to who travelled.

**Verdict:** **the difference holds.** Each measure says something different about a city:
- **Trips** show local movement into hubs, increasingly toward secondary cities.
- **Equipment units** show hub-dispatched supply, which shifted most strongly to secondary cities in H2.
- **Check-ins** show where events were held: mostly secondary cities, never Port Alder or Southpoint.

No single "busiest city" exists without saying which measure is meant.
