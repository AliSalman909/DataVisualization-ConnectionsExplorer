"""Preprocess the 2025 archive into the files the dashboard loads.

    python scripts/preprocess.py [RAW_DIR] [OUT_DIR]

Defaults: RAW_DIR = Assignment-3-Dataset/data, OUT_DIR = platform/data

The raw CSVs are only read, never modified. The script
  1. validates every table (headers, keys, joins, categories, dates, quantities),
  2. converts all dates to ISO YYYY-MM-DD (the supplied files mix ISO with
     M/D/YYYY, which is what a CSV re-saved by Excel looks like),
  3. adds lookup columns the browser needs (a person's institute and consortium,
     residents per city), and
  4. writes compact files to OUT_DIR, plus manifest.json recording the SHA-256
     of each raw file, row counts and the date formats found.

No rows are dropped or aggregated: every output row is one source row, so the
dashboard computes its counts from the same records the evidence panel shows.
Standard library only (Python 3.9+).
"""
import csv
import hashlib
import json
import platform as pyplatform
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "Assignment-3-Dataset" / "data"
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "platform" / "data"

WINDOW_START, WINDOW_END = date(2025, 1, 1), date(2026, 1, 1)  # [start, end)

HEADERS = {
    "countries": ["country_id", "name"],
    "locations": ["location_id", "country_id", "name", "tier", "longitude", "latitude"],
    "organizations": ["org_id", "parent_id", "name", "level"],
    "people": ["person_id", "unit_id", "home_id", "role"],
    "projects": ["project_id", "name"],
    "memberships": ["person_id", "project_id", "start", "end"],
    "conversations": ["conversation_id", "timestamp", "sender_id", "recipient_id", "channel", "text"],
    "tags": ["conversation_id", "topic"],
    "mentions": ["conversation_id", "location_id"],
    "trips": ["trip_id", "person_id", "origin_id", "destination_id", "depart", "arrive", "purpose"],
    "shipments": ["shipment_id", "origin_id", "destination_id", "dispatch", "receipt", "purpose", "quantity"],
    "events": ["event_id", "location_id", "date", "kind", "status"],
    "attendance": ["event_id", "person_id"],
}
ENUMS = {
    ("locations", "tier"): {"hub", "secondary"},
    ("organizations", "level"): {"consortium", "institute", "unit"},
    ("people", "role"): {"staff", "technician", "coordinator", "fellow", "service"},
    ("conversations", "channel"): {"direct", "renewal-monitor"},
    ("tags", "topic"): {"methods", "administration", "field-operations", "repair-passport"},
    ("trips", "purpose"): {"clinic", "training", "administration"},
    ("shipments", "purpose"): {"clinic", "maintenance"},
    ("events", "kind"): {"clinic", "training", "review", "open-day"},
    ("events", "status"): {"confirmed", "drill"},
}
TOPICS = ["methods", "administration", "field-operations", "repair-passport"]
CHANNELS = ["direct", "renewal-monitor"]

errors = []
date_formats = Counter()


def fail(msg):
    errors.append(msg)


def check(cond, msg):
    if not cond:
        fail(msg)


# ------------------------------------------------------------------ loading
def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load(name):
    path = RAW / f"{name}.csv"
    with open(path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        check(reader.fieldnames == HEADERS[name],
              f"{name}.csv: header {reader.fieldnames} != expected {HEADERS[name]}")
        rows = [{k: (v or "").strip() for k, v in r.items()} for r in reader]
    for (table, col), allowed in ENUMS.items():
        if table == name:
            bad = Counter(r[col] for r in rows if r[col] not in allowed)
            check(not bad, f"{name}.{col}: unexpected values {dict(bad)}")
    return rows


def unique(rows, cols, name):
    seen = Counter(tuple(r[c] for c in cols) for r in rows)
    dups = [k for k, n in seen.items() if n > 1]
    check(not dups, f"{name}: {len(dups)} duplicate keys on {cols}, e.g. {dups[:3]}")


def fk(rows, col, valid, name, allow_blank=False):
    bad = {r[col] for r in rows if r[col] not in valid and not (allow_blank and r[col] == "")}
    check(not bad, f"{name}.{col}: {len(bad)} values not found, e.g. {sorted(bad)[:5]}")


# ------------------------------------------------------------------ dates
ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
MDY = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4})$")


def parse_day(value, where):
    """ISO YYYY-MM-DD or M/D/YYYY (US order, as written by Excel) -> date."""
    m = ISO.match(value)
    if m:
        date_formats["YYYY-MM-DD"] += 1
        y, mo, d = map(int, m.groups())
    else:
        m = MDY.match(value)
        if not m:
            fail(f"{where}: unreadable date {value!r}")
            return None
        date_formats["M/D/YYYY"] += 1
        mo, d, y = map(int, m.groups())
    try:
        return date(y, mo, d)
    except ValueError:
        fail(f"{where}: invalid date {value!r}")
        return None


def in_window(d, where, end_inclusive=False):
    if d is None:  # already reported by parse_day
        return
    ok = WINDOW_START <= d and (d <= WINDOW_END if end_inclusive else d < WINDOW_END)
    check(ok, f"{where}: {d} outside observation window")


# ------------------------------------------------------------------ main
def main():
    t0 = time.perf_counter()
    if not RAW.is_dir():
        sys.exit(f"Raw data folder not found: {RAW}")
    print(f"Reading {RAW}")
    raw = {name: load(name) for name in HEADERS}

    countries, locations, orgs = raw["countries"], raw["locations"], raw["organizations"]
    people, projects, memberships = raw["people"], raw["projects"], raw["memberships"]
    conversations, tags, mentions = raw["conversations"], raw["tags"], raw["mentions"]
    trips, shipments, events, attendance = raw["trips"], raw["shipments"], raw["events"], raw["attendance"]

    # ---- keys and joins
    unique(countries, ["country_id"], "countries")
    unique(locations, ["location_id"], "locations")
    unique(orgs, ["org_id"], "organizations")
    unique(people, ["person_id"], "people")
    unique(projects, ["project_id"], "projects")
    unique(memberships, ["person_id", "project_id", "start"], "memberships")
    unique(conversations, ["conversation_id"], "conversations")
    unique(tags, ["conversation_id", "topic"], "tags")
    unique(mentions, ["conversation_id", "location_id"], "mentions")
    unique(trips, ["trip_id"], "trips")
    unique(shipments, ["shipment_id"], "shipments")
    unique(events, ["event_id"], "events")
    unique(attendance, ["event_id", "person_id"], "attendance")

    country_ids = {r["country_id"] for r in countries}
    loc_ids = {r["location_id"] for r in locations}
    org_by_id = {r["org_id"]: r for r in orgs}
    person_ids = {r["person_id"] for r in people}
    project_ids = {r["project_id"] for r in projects}
    conv_ids = {r["conversation_id"] for r in conversations}
    event_ids = {r["event_id"] for r in events}

    fk(locations, "country_id", country_ids, "locations")
    fk(orgs, "parent_id", set(org_by_id), "organizations", allow_blank=True)
    fk(people, "unit_id", {k for k, v in org_by_id.items() if v["level"] == "unit"}, "people")
    fk(people, "home_id", loc_ids, "people")
    fk(memberships, "person_id", person_ids, "memberships")
    fk(memberships, "project_id", project_ids, "memberships")
    for col in ("sender_id", "recipient_id"):
        fk(conversations, col, person_ids, "conversations")
    fk(tags, "conversation_id", conv_ids, "tags")
    fk(mentions, "conversation_id", conv_ids, "mentions")
    fk(mentions, "location_id", loc_ids, "mentions")
    fk(trips, "person_id", person_ids, "trips")
    for t in (trips, shipments):
        fk(t, "origin_id", loc_ids, "trips/shipments")
        fk(t, "destination_id", loc_ids, "trips/shipments")
    fk(events, "location_id", loc_ids, "events")
    fk(attendance, "event_id", event_ids, "attendance")
    fk(attendance, "person_id", person_ids, "attendance")

    # ---- organization tree: consortium (root) -> institute -> unit
    parent_level = {"consortium": "", "institute": "consortium", "unit": "institute"}
    for o in orgs:
        p = org_by_id.get(o["parent_id"])
        check((p["level"] if p else "") == parent_level[o["level"]],
              f"organizations: {o['org_id']} ({o['level']}) has parent level {p['level'] if p else 'none'}")
    institute_of = {u: org_by_id[u]["parent_id"] for u, o in org_by_id.items() if o["level"] == "unit"}
    consortium_of = {i: org_by_id[i]["parent_id"] for i, o in org_by_id.items() if o["level"] == "institute"}

    # ---- people
    service = {r["person_id"] for r in people if r["role"] == "service"}
    residents = Counter(r["home_id"] for r in people if r["role"] != "service")

    # ---- conversations: one topic each, at most one mention each, timestamps in window
    topic_of = defaultdict(list)
    for r in tags:
        topic_of[r["conversation_id"]].append(r["topic"])
    multi_topic = sum(1 for v in topic_of.values() if len(v) != 1)
    check(len(topic_of) == len(conversations) and multi_topic == 0,
          f"tags: expected exactly one topic per message ({len(topic_of)} tagged, {multi_topic} with several)")
    mention_of = defaultdict(list)
    for r in mentions:
        mention_of[r["conversation_id"]].append(r["location_id"])
    multi_mention = sum(1 for v in mention_of.values() if len(v) > 1)
    check(multi_mention == 0, f"mentions: {multi_mention} messages have several place references")

    texts, text_index = [], {}
    msg_rows, prev_ts = [], None
    for i, r in enumerate(conversations):
        cid = r["conversation_id"]
        check(cid == f"M{i + 1:06d}", f"conversations: row {i + 2} id {cid} breaks the M000001.. sequence")
        try:
            ts = datetime.strptime(r["timestamp"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        except ValueError:
            fail(f"conversations {cid}: unreadable timestamp {r['timestamp']!r}")
            continue
        in_window(ts.date(), f"conversations {cid}")
        check(prev_ts is None or ts >= prev_ts, f"conversations {cid}: not in time order")
        prev_ts = ts
        check(r["sender_id"] != r["recipient_id"], f"conversations {cid}: sender = recipient")
        check(r["recipient_id"] not in service, f"conversations {cid}: service account as recipient")
        check((r["sender_id"] in service) == (r["channel"] == "renewal-monitor"),
              f"conversations {cid}: channel {r['channel']} does not match sender type")
        if r["text"] not in text_index:
            text_index[r["text"]] = len(texts)
            texts.append(r["text"])
        msg_rows.append([i + 1, int(ts.timestamp()), r["sender_id"], r["recipient_id"],
                         CHANNELS.index(r["channel"]), TOPICS.index(topic_of[cid][0]) if topic_of[cid] else "",
                         mention_of[cid][0] if mention_of[cid] else "", text_index[r["text"]]])

    # ---- dated tables -> ISO
    def iso(d):
        return d.isoformat() if d else ""

    mem_rows, spans = [], defaultdict(list)
    for r in memberships:
        where = f"memberships {r['person_id']}/{r['project_id']}"
        s = parse_day(r["start"], where)
        in_window(s, where)
        e = parse_day(r["end"], where) if r["end"] else None
        if e:
            in_window(e, where, end_inclusive=True)
            check(s is None or e > s, f"{where}: end {e} not after start {s}")
        mem_rows.append([r["person_id"], r["project_id"], iso(s), iso(e or WINDOW_END), 0 if e else 1])
        if s:
            spans[(r["person_id"], r["project_id"])].append((s, e or WINDOW_END))
    # overlapping intervals for the same person and project would double-count member-days
    for (person, project), iv in spans.items():
        iv.sort()
        for (s0, e0), (s1, _) in zip(iv, iv[1:]):
            check(s1 >= e0, f"memberships {person}/{project}: intervals overlap ({s0}..{e0} and from {s1})")

    trip_rows = []
    for r in trips:
        where = f"trips {r['trip_id']}"
        dep, arr = parse_day(r["depart"], where), parse_day(r["arrive"], where)
        in_window(dep, where), in_window(arr, where)
        check(dep is None or arr is None or arr >= dep, f"{where}: arrives before departing")
        check(r["origin_id"] != r["destination_id"], f"{where}: origin = destination")
        trip_rows.append([r["trip_id"], r["person_id"], r["origin_id"], r["destination_id"],
                          iso(dep), iso(arr), r["purpose"]])

    ship_rows = []
    for r in shipments:
        where = f"shipments {r['shipment_id']}"
        dis, rec = parse_day(r["dispatch"], where), parse_day(r["receipt"], where)
        in_window(dis, where), in_window(rec, where)
        check(dis is None or rec is None or rec >= dis, f"{where}: received before dispatch")
        check(r["quantity"].isdigit() and int(r["quantity"]) > 0, f"{where}: quantity {r['quantity']!r}")
        ship_rows.append([r["shipment_id"], r["origin_id"], r["destination_id"], iso(dis), iso(rec),
                          r["purpose"], r["quantity"]])

    event_rows = []
    for r in events:
        d = parse_day(r["date"], f"events {r['event_id']}")
        in_window(d, f"events {r['event_id']}")
        event_rows.append([r["event_id"], r["location_id"], iso(d), r["kind"], r["status"]])

    # ---- stop before writing anything if the data are not what the dashboard assumes
    if errors:
        print(f"\nVALIDATION FAILED ({len(errors)} problems). Nothing was written.")
        for e in errors[:40]:
            print("  -", e)
        sys.exit(1)

    # ---- write outputs
    OUT.mkdir(parents=True, exist_ok=True)

    def write_csv(name, header, rows):
        with open(OUT / name, "w", encoding="utf-8", newline="") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(header)
            w.writerows(rows)

    write_csv("people.csv", ["person_id", "unit_id", "institute_id", "consortium_id", "home_id", "role"],
              [[r["person_id"], r["unit_id"], institute_of[r["unit_id"]],
                consortium_of[institute_of[r["unit_id"]]], r["home_id"], r["role"]] for r in people])
    write_csv("memberships.csv", ["person_id", "project_id", "start", "end", "ongoing"], mem_rows)
    write_csv("messages.csv", ["n", "ts", "sender_id", "recipient_id", "channel", "topic", "mention_id", "text_id"],
              msg_rows)
    write_csv("trips.csv", ["trip_id", "person_id", "origin_id", "destination_id", "depart", "arrive", "purpose"],
              trip_rows)
    write_csv("shipments.csv",
              ["shipment_id", "origin_id", "destination_id", "dispatch", "receipt", "purpose", "quantity"], ship_rows)
    write_csv("events.csv", ["event_id", "location_id", "date", "kind", "status"], event_rows)
    write_csv("attendance.csv", ["event_id", "person_id"], [[r["event_id"], r["person_id"]] for r in attendance])
    with open(OUT / "texts.json", "w", encoding="utf-8") as f:
        json.dump(texts, f, ensure_ascii=False, separators=(",", ":"))

    meta = {
        "window": {"start": WINDOW_START.isoformat(), "end_exclusive": WINDOW_END.isoformat(), "timezone": "UTC"},
        "codes": {"messages.channel": CHANNELS, "messages.topic": TOPICS,
                  "messages.n": "message number; conversation_id = 'M' + n zero-padded to 6 digits",
                  "messages.ts": "send time, Unix seconds UTC",
                  "messages.text_id": "index into texts.json",
                  "memberships.end": "exclusive; ongoing=1 means blank in source, set to window end"},
        "countries": [{"id": r["country_id"], "name": r["name"]} for r in countries],
        "locations": [{"id": r["location_id"], "country_id": r["country_id"], "name": r["name"], "tier": r["tier"],
                       "lon": float(r["longitude"]), "lat": float(r["latitude"]),
                       "residents": residents[r["location_id"]]} for r in locations],
        "organizations": [{"id": r["org_id"], "parent_id": r["parent_id"] or None, "name": r["name"],
                           "level": r["level"]} for r in orgs],
        "projects": [{"id": r["project_id"], "name": r["name"]} for r in projects],
    }
    with open(OUT / "meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)

    manifest = {
        "built_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "python": pyplatform.python_version(),
        "raw_dir": str(RAW),
        "raw_files": {name: {"rows": len(rows), "sha256": sha256(RAW / f"{name}.csv")} for name, rows in raw.items()},
        "date_formats_found": dict(date_formats),
        "checks": "headers, unique keys, joins, categories, org levels, one topic and at most one place per "
                  "message, message id sequence and time order, channel matches sender type, all dates inside "
                  "[2025-01-01, 2026-01-01), arrival >= departure, receipt >= dispatch, quantity > 0, "
                  "membership end > start, no overlapping memberships for the same person and project",
        "summary": {"people": len(people) - len(service), "service_accounts": len(service),
                    "messages": len(msg_rows), "distinct_texts": len(texts),
                    "messages_with_place": sum(1 for r in msg_rows if r[6]),
                    "trips": len(trip_rows), "shipments": len(ship_rows),
                    "equipment_units": sum(int(r[6]) for r in ship_rows),
                    "events": len(event_rows), "checkins": len(attendance),
                    "memberships": len(mem_rows)},
        "outputs": {p.name: p.stat().st_size for p in sorted(OUT.iterdir()) if p.name != "manifest.json"},
    }
    with open(OUT / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)

    print("Validation passed.")
    print("Date formats found:", dict(date_formats))
    print("Summary:", manifest["summary"])
    total = 0
    for name, size in manifest["outputs"].items():
        total += size
        print(f"  {name:<16} {size / 1e6:6.2f} MB")
    print(f"  {'total':<16} {total / 1e6:6.2f} MB  -> {OUT}")
    print(f"Done in {time.perf_counter() - t0:.1f} s")


if __name__ == "__main__":
    main()
