"""Reproduce every figure quoted in docs/investigation-plan.md.

Usage:
    python analysis/plan_checks.py "<path to dataset>/data"

Reads the 2025 archive CSVs directly. Dates are parsed with format="mixed" because
the supplied files use ISO (YYYY-MM-DD) in some tables and M/D/YYYY in others.
Membership `end` is exclusive; a blank end means ongoing through 2026-01-01.
"""
import sys
import warnings

import pandas as pd

warnings.filterwarnings("ignore")
DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
H1 = (pd.Timestamp("2025-01-01"), pd.Timestamp("2025-07-01"))
H2 = (pd.Timestamp("2025-07-01"), pd.Timestamp("2026-01-01"))
WINDOW_END = pd.Timestamp("2026-01-01")


def read(name):
    return pd.read_csv(f"{DATA}/{name}.csv", dtype=str, keep_default_na=False)


def to_date(s):
    return pd.to_datetime(s, format="mixed")


people, orgs, locs = read("people"), read("organizations"), read("locations")
conv, trips, ships = read("conversations"), read("trips"), read("shipments")
events, attend, members = read("events"), read("attendance"), read("memberships")

P = people.set_index("person_id")
P["institute"] = P.unit_id.map(orgs.set_index("org_id").parent_id)
L = locs.set_index("location_id")

conv["t"] = pd.to_datetime(conv.timestamp).dt.tz_localize(None)
human = conv[~conv.sender_id.isin(P.index[P.role == "service"])]
trips["arr"] = to_date(trips.arrive)
ships["rec"] = to_date(ships.receipt)
ships["units"] = ships.quantity.astype(int)
events["day"] = to_date(events.date)
members["s"] = to_date(members.start)
members["e"] = pd.to_datetime(members.end.replace("", None), format="mixed").fillna(WINDOW_END)


def member_days(g, lo=H1[0], hi=WINDOW_END):
    return (g.e.clip(upper=hi) - g.s.clip(lower=lo)).dt.days.clip(lower=0).sum()


def active_rows(rows, key, when, g):
    x = rows.merge(g[["person_id", "s", "e"]], left_on=key, right_on="person_id")
    return x[(x[when] >= x.s) & (x[when] < x.e)]


# ---------------------------------------------------------------- Q1 projects
print("=" * 70, "\nQ1  PROJECTS\n" + "=" * 70)
snap = pd.Timestamp("2025-12-31")
act = members[(members.s <= snap) & (members.e > snap)]
print("Distinct active members at snapshot 2025-12-31:",
      act.groupby("project_id").person_id.nunique().to_dict(), "| union:", act.person_id.nunique())
print("Distinct people ever in 2025:", members.groupby("project_id").person_id.nunique().to_dict(),
      "| union:", members.person_id.nunique())
per_person = members.groupby("person_id").project_id.nunique()
print("People on 2+ projects:", int((per_person > 1).sum()))

nonmem = set(P.index[P.role != "service"]) - set(members.person_id)
nm_msgs = human[human.sender_id.isin(nonmem)]
nm_trips = trips[trips.person_id.isin(nonmem)]
print(f"\nNon-members: {len(nonmem)} people | messages {len(nm_msgs)} -> "
      f"{30 * len(nm_msgs) / (len(nonmem) * 365):.3f} per person per 30 d | trip legs {len(nm_trips)} -> "
      f"{30 * len(nm_trips) / (len(nonmem) * 365):.4f} per person per 30 d")
big = set(P.index[P.institute.isin(["I01", "I10"])])
nm_small = nm_msgs[~nm_msgs.sender_id.isin(big)]
print(f"Non-members excluding I01/I10 senders: {30 * len(nm_small) / (len(nonmem - big) * 365):.3f} msgs per 30 d")

multi = set(per_person.index[per_person > 1])
print("\nproject | members | msgs | msgs/30d | to fellow | non-member baseline | legs | travellers | legs/30d"
      " | msgs/30d excl I01,I10 | legs/30d excl multi | H1->H2 msgs/30d | H1->H2 legs/30d")
for pid, g in members.groupby("project_id"):
    md = member_days(g)
    m = active_rows(human, "sender_id", "t", g)
    t = active_rows(trips, "person_id", "arr", g)
    fellows = set(g.person_id)
    fellow = m.recipient_id.isin(fellows).mean()
    base = nm_msgs.recipient_id.isin(fellows).mean()
    gs = g[~g.person_id.isin(big)]
    ms_small = active_rows(human, "sender_id", "t", gs)
    gm = g[~g.person_id.isin(multi)]
    tm = active_rows(trips, "person_id", "arr", gm)
    halves = []
    for lo, hi in (H1, H2):
        d = member_days(g, lo, hi)
        halves.append((30 * ((m.t >= lo) & (m.t < hi)).sum() / d, 30 * ((t.arr >= lo) & (t.arr < hi)).sum() / d))
    print(f"{pid} | {g.person_id.nunique()} | {len(m)} | {30 * len(m) / md:.3f} | {fellow:.2%} | {base:.2%} | "
          f"{len(t)} | {t.person_id.nunique()} | {30 * len(t) / md:.4f} | {30 * len(ms_small) / member_days(gs):.3f} | "
          f"{30 * len(tm) / member_days(gm):.4f} | {halves[0][0]:.3f}->{halves[1][0]:.3f} | "
          f"{halves[0][1]:.4f}->{halves[1][1]:.4f}")

# ---------------------------------------------------------------- Q2 cities
print("\n" + "=" * 70, "\nQ2  CITIES\n" + "=" * 70)
confirmed = events[events.status == "confirmed"]
chk = attend.merge(confirmed, on="event_id")


def city_table(lo, hi):
    tr = trips[(trips.arr >= lo) & (trips.arr < hi)]
    sh = ships[(ships.rec >= lo) & (ships.rec < hi)]
    ev = confirmed[(confirmed.day >= lo) & (confirmed.day < hi)]
    ck = chk[(chk.day >= lo) & (chk.day < hi)]
    T = pd.DataFrame({
        "tier": L.tier,
        "residents": P[P.role != "service"].home_id.value_counts(),
        "legs": tr.destination_id.value_counts(),
        "travellers": tr.groupby("destination_id").person_id.nunique(),
        "consignments": sh.destination_id.value_counts(),
        "units": sh.groupby("destination_id").units.sum(),
        "events": ev.location_id.value_counts(),
        "checkins": ck.location_id.value_counts(),
    }).fillna(0)
    T.index = T.index.map(L.name)
    return T


full = city_table(H1[0], WINDOW_END)
print(full.astype({c: int for c in full.columns if c != "tier"}).sort_values("legs", ascending=False).to_string())
print("\nResidents per city (excl. service accounts):", int(full.residents.min()), "-", int(full.residents.max()))
print("Totals: legs", int(full.legs.sum()), "| consignments", int(full.consignments.sum()), "| units",
      int(full.units.sum()), "| confirmed events", int(full.events.sum()), "| check-ins", int(full.checkins.sum()),
      "| drill E047 check-ins", int((attend.event_id == "E047").sum()))
print("Shipment origins by tier:", ships.origin_id.map(L.tier).value_counts().to_dict())
cols = ["legs", "units", "checkins"]
for label, sub in (("all 24 cities", full), ("18 secondary cities", full[full.tier == "secondary"])):
    rho = sub[cols].corr("spearman").round(2)
    print(f"Spearman, {label}: legs~units {rho.loc['legs', 'units']}, legs~checkins {rho.loc['legs', 'checkins']}, "
          f"units~checkins {rho.loc['units', 'checkins']}")
for lo, hi in (H1, H2):
    T = city_table(lo, hi)
    share = (T.groupby("tier")[cols].sum() / T[cols].sum()).loc["secondary"]
    print(f"{lo.date()}..{(hi - pd.Timedelta(days=1)).date()}: secondary share legs {share.legs:.1%}, units {share.units:.1%}, "
          f"check-ins {share.checkins:.1%} | rho legs~units all {T[['legs', 'units']].corr('spearman').iloc[0, 1]:.2f}, "
          f"secondary {T[T.tier == 'secondary'][['legs', 'units']].corr('spearman').iloc[0, 1]:.2f}")
    print("   top 5 legs:", list(T.legs.nlargest(5).index), "| units:", list(T.units.nlargest(5).index),
          "| check-ins:", list(T.checkins.nlargest(5).index))

pa = trips[trips.destination_id == "L01"]
local = pa.origin_id.isin(["L02", "L03", "L04"])
print(f"\nPort Alder (L01): {len(pa)} legs, {pa.person_id.nunique()} distinct travellers; "
      f"{local.sum()} from Wrenford/Greywick/Stonebay; {len(pa) - local.sum()} from elsewhere")
for hub in ["L05", "L09", "L13", "L17", "L21"]:
    x = trips[trips.destination_id == hub]
    print(f"  {L.name[hub]}: {len(x)} legs, same-country origin {(x.origin_id.map(L.country_id) == L.country_id[hub]).mean():.0%}")
dep = trips.origin_id.value_counts()
sec = L.index[L.tier == "secondary"]
print("Legs departing Orvessa secondaries:", dep[["L02", "L03", "L04"]].to_dict(),
      "| other secondaries range:", int(dep[sec.difference(["L02", "L03", "L04"])].min()), "-",
      int(dep[sec.difference(["L02", "L03", "L04"])].max()))
print(f"Legs starting at the traveller's home city: {(trips.origin_id == trips.person_id.map(P.home_id)).mean():.1%}")

# Event co-occurrence: attendees with a trip into the venue within +/-7 days of the event date
rows = []
for e in events.itertuples():
    who = set(attend[attend.event_id == e.event_id].person_id)
    hit = trips[trips.person_id.isin(who) & (trips.destination_id == e.location_id)
                & ((trips.arr - e.day).abs().dt.days <= 7)].person_id.nunique()
    rows.append((e.kind, e.status, len(who), hit))
E = pd.DataFrame(rows, columns=["kind", "status", "checkins", "with_trip"])
nonclinic = E[E.kind != "clinic"]
clinic = E[(E.kind == "clinic") & (E.status == "confirmed")]
print(f"Non-clinic events: {len(nonclinic)} events, {nonclinic.checkins.sum()} check-ins, "
      f"{nonclinic.with_trip.sum()} with a matching trip (+/-7 d)")
print(f"Confirmed clinic events: {len(clinic)} events, {clinic.checkins.sum()} check-ins, "
      f"{clinic.with_trip.sum()} with a matching trip (+/-7 d)")
