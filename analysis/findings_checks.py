"""Reproduce every number and source ID quoted in docs/findings.md from the raw CSVs.

Usage:
    python analysis/findings_checks.py "<dataset folder>/data"

Independent of the platform code (pandas on the raw files). Dates are parsed with
format="mixed" because the supplied files mix ISO and M/D/YYYY. Membership end is
exclusive; a blank end means ongoing through 2026-01-01.
"""
import sys
import warnings

import pandas as pd

warnings.filterwarnings("ignore")
D = sys.argv[1] if len(sys.argv) > 1 else "Assignment-3-Dataset/data"
r = lambda n: pd.read_csv(f"{D}/{n}.csv", dtype=str, keep_default_na=False)
day = lambda s: pd.to_datetime(s, format="mixed")
c, tg, tr, sh, ev, att, pp, org, ms, loc = [r(n) for n in
    "conversations tags trips shipments events attendance people organizations memberships locations".split()]
P = pp.set_index("person_id")
O = org.set_index("org_id")
P["inst"] = P.unit_id.map(O.parent_id)
L = loc.set_index("location_id")
c = c.merge(tg, on="conversation_id")
c["t"] = pd.to_datetime(c.timestamp).dt.tz_localize(None).dt.normalize()
tr["arr"] = day(tr.arrive)
sh["rec"] = day(sh.receipt)
sh["q"] = sh.quantity.astype(int)
ev["d"] = day(ev.date)
ms["s"] = day(ms.start)
ms["e"] = pd.to_datetime(ms.end.replace("", None), format="mixed").fillna(pd.Timestamp("2026-01-01"))
H1 = (pd.Timestamp("2025-01-01"), pd.Timestamp("2025-07-01"))
H2 = (pd.Timestamp("2025-07-01"), pd.Timestamp("2026-01-01"))
human = c[~c.sender_id.isin(P.index[P.role == "service"])]


def active(rows, key, when, g):
    x = rows.merge(g[["person_id", "s", "e"]], left_on=key, right_on="person_id")
    return x[(x[when] >= x.s) & (x[when] < x.e)]


def mdays(g, lo, hi):
    return (g.e.clip(upper=hi) - g.s.clip(lower=lo)).dt.days.clip(lower=0).sum()


print("=" * 72 + "\nFINDING 1  (Q1 projects)\n" + "=" * 72)
members = set(ms.person_id)
for pid in ["J01", "J02", "J03", "J04"]:
    g = ms[ms.project_id == pid]
    m = active(human, "sender_id", "t", g)
    fellow = m[m.recipient_id.isin(set(g.person_id))]
    print(f"{pid}: {len(m)} messages while active, {len(fellow)} to fellow members; first fellow IDs:",
          fellow.conversation_id.head(3).tolist())

# J04's lower message rate: role mix and both halves
g4 = ms[ms.project_id == "J04"]
roles = lambda ids: P.loc[list(ids)].role.value_counts(normalize=True).round(3).to_dict()
print("\nRole mix J04:", roles(set(g4.person_id)), "| everyone else on a project:", roles(members - set(g4.person_id)))
per_role = human.groupby(human.sender_id.map(P.role)).size() / P.role.value_counts()
print("Messages per person per year by role (all people):", per_role.round(2).dropna().to_dict())
for lo, hi in (H1, H2):
    m = active(human, "sender_id", "t", g4)
    n = ((m.t >= lo) & (m.t < hi)).sum()
    print(f"J04 msgs/member/30d {lo.date()}..: {30 * n / mdays(g4, lo, hi):.3f}")

# J02's trip increase
g2 = ms[ms.project_id == "J02"]
t2 = active(tr, "person_id", "arr", g2)
t2["half"] = (t2.arr >= H2[0]).map({False: "H1", True: "H2"})
print("\nJ02 legs while active by half:", t2.half.value_counts().sort_index().to_dict(),
      "| distinct travellers:", t2.groupby("half").person_id.nunique().to_dict())
print("J02 legs/member/30d H1, H2:", [round(30 * (t2.half == h).sum() / mdays(g2, *rng), 4) for h, rng in (("H1", H1), ("H2", H2))])
print("J02 H2 legs by purpose:", t2[t2.half == "H2"].purpose.value_counts().to_dict(),
      "| by destination tier:", t2[t2.half == "H2"].destination_id.map(L.tier).value_counts().to_dict())
print("J02 legs by arrival month:", t2.arr.dt.month.value_counts().sort_index().to_dict())
nonmem = set(P.index[P.role != "service"]) - members
tn = tr[tr.person_id.isin(nonmem)]
print("No-project legs/person/30d H1, H2:", [round(30 * ((tn.arr >= lo) & (tn.arr < hi)).sum() / (len(nonmem) * (hi - lo).days), 4) for lo, hi in (H1, H2)])

# link to the autumn clinic events (confirmed clinic events only)
clinics = ev[(ev.kind == "clinic") & (ev.status == "confirmed")].sort_values("d")
ca = att[att.event_id.isin(clinics.event_id)].merge(clinics, on="event_id")
j02_any = set(g2.person_id)
ca["j02_active"] = [any((g2.person_id == p) & (g2.s <= d) & (g2.e > d)) for p, d in zip(ca.person_id, ca.d)]
print("\nConfirmed clinic events:", [f"{e.event_id} {L.name[e.location_id]} {e.d.date()}" for e in clinics.itertuples()])
print(f"Check-ins at them: {len(ca)}; by active J02 members: {ca.j02_active.sum()}")
near = t2.merge(clinics[["event_id", "location_id", "d"]], left_on="destination_id", right_on="location_id")
near = near[(near.arr - near.d).abs().dt.days <= 7]
print(f"J02 legs (while active) arriving at a clinic city within 7 days of its clinic: {near.trip_id.nunique()} of {(t2.half == 'H2').sum()} H2 legs;"
      " sample IDs:", near.sort_values("arr").trip_id.head(4).tolist())
checked_in = near[[((att.event_id == e) & (att.person_id == p)).any() for e, p in zip(near.event_id, near.person_id)]]
print(f"  ... of which the traveller also checked in at that clinic: {checked_in.trip_id.nunique()}")
outside = t2[(t2.half == "H2") & ~t2.trip_id.isin(near.trip_id)]
print("J02 H2 legs NOT near a clinic event:", len(outside), "-> legs/member/30d", round(30 * len(outside) / mdays(g2, *H2), 4))

print("\n" + "=" * 72 + "\nFINDING 2  (Q2 cities)\n" + "=" * 72)
pa = tr[tr.destination_id == "L01"]
local = pa[pa.origin_id.isin(["L02", "L03", "L04"])]
print(f"Port Alder (L01): {len(pa)} legs, {pa.person_id.nunique()} distinct travellers; from Wrenford/Greywick/Stonebay {len(local)}; from elsewhere {len(pa) - len(local)}")
print("  by origin:", pa.origin_id.map(L.name).value_counts().head(4).to_dict())
wp = tr[(tr.origin_id == "L02") & (tr.destination_id == "L01")]
print(f"Wrenford -> Port Alder: {len(wp)} legs, {wp.person_id.nunique()} travellers; first IDs {wp.trip_id.head(3).tolist()}")
print("  purposes:", wp.purpose.value_counts().to_dict(), "| traveller home in Orvessa:", round((wp.person_id.map(P.home_id).map(L.country_id) == "C01").mean(), 3))
dep = tr.origin_id.value_counts()
print("Departures from Orvessa secondaries:", dep[["L02", "L03", "L04"]].to_dict(), "| other secondaries:",
      int(dep[[i for i in L.index if L.tier[i] == "secondary" and i not in ("L02", "L03", "L04")]].min()), "-",
      int(dep[[i for i in L.index if L.tier[i] == "secondary" and i not in ("L02", "L03", "L04")]].max()))
print("Legs starting at the traveller's home city:", round((tr.origin_id == tr.person_id.map(P.home_id)).mean(), 3))
spa = sh[sh.destination_id == "L01"]
print(f"Shipments into Port Alder: {len(spa)} consignments, {spa.q.sum()} units; first IDs {spa.shipment_id.head(3).tolist()}")
conf = ev[ev.status == "confirmed"]
ci = att.merge(conf, on="event_id")
print("Events at Port Alder:", (ev.location_id == "L01").sum(), "| at Southpoint:", (ev.location_id == "L17").sum())
wr = conf[conf.location_id == "L02"].sort_values("d")
print("Wrenford confirmed events:", [(e.event_id, e.kind, str(e.d.date()), int((att.event_id == e.event_id).sum())) for e in wr.itertuples()])
print("Wrenford: legs in", (tr.destination_id == "L02").sum(), "| units in", sh[sh.destination_id == "L02"].q.sum(),
      "| check-ins", (ci.location_id == "L02").sum())

T = pd.DataFrame({"tier": L.tier, "legs": tr.destination_id.value_counts(), "units": sh.groupby("destination_id").q.sum(),
                  "chk": ci.location_id.value_counts()}).fillna(0)
for lab, sub in (("all 24", T), ("18 secondary", T[T.tier == "secondary"])):
    s = sub[["legs", "units", "chk"]].corr("spearman")
    print(f"Spearman {lab}: legs~units {s.loc['legs', 'units']:.2f}, legs~check-ins {s.loc['legs', 'chk']:.2f}, units~check-ins {s.loc['units', 'chk']:.2f}")
for nm, (lo, hi) in (("H1", H1), ("H2", H2)):
    a = tr[(tr.arr >= lo) & (tr.arr < hi)].destination_id.value_counts()
    b = sh[(sh.rec >= lo) & (sh.rec < hi)].groupby("destination_id").q.sum()
    e = ci[(ci.d >= lo) & (ci.d < hi)].location_id.value_counts()
    X = pd.DataFrame({"tier": L.tier, "legs": a, "units": b, "chk": e}).fillna(0)
    sec = X[X.tier == "secondary"]
    print(f"{nm}: secondary share legs {sec.legs.sum() / X.legs.sum():.1%}, units {sec.units.sum() / X.units.sum():.1%}, check-ins {sec.chk.sum() / X.chk.sum():.1%};"
          f" rho legs~units all {X[['legs', 'units']].corr('spearman').iloc[0, 1]:.2f}, secondary {sec[['legs', 'units']].corr('spearman').iloc[0, 1]:.2f}")

# events and travel: how many check-ins have a matching trip into the venue within 7 days?
rows = []
for e in conf.itertuples():
    who = set(att[att.event_id == e.event_id].person_id)
    hit = tr[tr.person_id.isin(who) & (tr.destination_id == e.location_id) & ((tr.arr - e.d).abs().dt.days <= 7)].person_id.nunique()
    rows.append((e.kind, len(who), hit))
E = pd.DataFrame(rows, columns=["kind", "checkins", "hit"])
print("Check-ins with a matching trip (+/-7 d):", E.groupby(E.kind == "clinic")[["checkins", "hit"]].sum().rename(index={True: "clinic", False: "other"}).to_dict("index"))
