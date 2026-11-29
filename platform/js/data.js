/* 4.1 Data loading.
   Fetches the files written by scripts/preprocess.py and turns them into lookup
   indexes and typed arrays, so every view can filter all 218,291 messages quickly.
   No rows are aggregated here: counts in the views come straight from these rows. */
import { T0, DAY, NDAYS, isoToDay } from "./util.js";

const FILES = ["meta.json", "manifest.json", "texts.json", "people.csv", "memberships.csv",
  "messages.csv", "trips.csv", "shipments.csv", "events.csv", "attendance.csv"];

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

export async function loadData(base, onProgress = () => {}) {
  const t0 = performance.now();
  let done = 0;
  const raw = Object.fromEntries(await Promise.all(FILES.map(async name => {
    const text = await fetchText(base + name);
    onProgress(++done, FILES.length, name);
    return [name, text];
  })));
  const tFetched = performance.now();

  const meta = JSON.parse(raw["meta.json"]);
  const db = { meta, manifest: JSON.parse(raw["manifest.json"]), texts: JSON.parse(raw["texts.json"]) };

  // ---- places
  db.countries = meta.countries;
  db.countryIndex = new Map(db.countries.map((c, i) => [c.id, i]));
  db.locations = meta.locations.map(l => ({ ...l, country: db.countryIndex.get(l.country_id) }));
  db.locIndex = new Map(db.locations.map((l, i) => [l.id, i]));

  // ---- organization tree: consortium -> institute -> unit
  db.orgs = meta.organizations;
  db.orgById = new Map(db.orgs.map(o => [o.id, o]));
  db.children = d3.group(db.orgs.filter(o => o.parent_id), o => o.parent_id);
  db.consortia = db.orgs.filter(o => o.level === "consortium");
  db.institutes = db.orgs.filter(o => o.level === "institute");
  db.units = db.orgs.filter(o => o.level === "unit");
  db.unitIndex = new Map(db.units.map((u, i) => [u.id, i]));
  db.instIndex = new Map(db.institutes.map((o, i) => [o.id, i]));
  db.consIndex = new Map(db.consortia.map((o, i) => [o.id, i]));

  db.projects = meta.projects;
  db.projIndex = new Map(db.projects.map((p, i) => [p.id, i]));

  // ---- people (24,000 people + 12 service accounts), one slot per account
  db.roles = ["staff", "technician", "coordinator", "fellow", "service"];
  const people = d3.csvParse(raw["people.csv"]);
  const N = people.length;
  db.nPeople = N;
  db.pId = new Array(N);
  db.pUnit = new Uint8Array(N);
  db.pInst = new Uint8Array(N);
  db.pCons = new Uint8Array(N);
  db.pHome = new Uint8Array(N);
  db.pRole = new Uint8Array(N);
  db.pSvc = new Uint8Array(N);
  db.personIndex = new Map();
  people.forEach((r, i) => {
    db.pId[i] = r.person_id;
    db.personIndex.set(r.person_id, i);
    db.pUnit[i] = db.unitIndex.get(r.unit_id);
    db.pInst[i] = db.instIndex.get(r.institute_id);
    db.pCons[i] = db.consIndex.get(r.consortium_id);
    db.pHome[i] = db.locIndex.get(r.home_id);
    db.pRole[i] = db.roles.indexOf(r.role);
    db.pSvc[i] = r.role === "service" ? 1 : 0;
  });

  // ---- memberships: start inclusive, end exclusive (blank end -> 2026-01-01, flagged ongoing)
  db.memberships = d3.csvParse(raw["memberships.csv"], r => ({
    p: db.personIndex.get(r.person_id), proj: db.projIndex.get(r.project_id),
    s: isoToDay(r.start), e: isoToDay(r.end), ongoing: r.ongoing === "1",
  }));
  // projIntervals[project][person] = [[start, end), ...] or null
  db.projIntervals = db.projects.map(() => new Array(N).fill(null));
  for (const m of db.memberships) (db.projIntervals[m.proj][m.p] ??= []).push([m.s, m.e]);
  // projMember[project][person] = 1 if listed as a member at any time in 2025 (for "to fellow members")
  db.projMember = db.projects.map(() => new Uint8Array(N));
  for (const m of db.memberships) db.projMember[m.proj][m.p] = 1;

  // ---- messages: columnar typed arrays. The file has no quoted fields, so a plain split is safe.
  const lines = raw["messages.csv"].split("\n");
  const n = lines.length - 1 - (lines[lines.length - 1] === "" ? 1 : 0);
  db.nMsg = n;
  db.mN = new Uint32Array(n);      // message number (M000001 -> 1)
  db.mTs = new Uint32Array(n);     // send time, Unix seconds UTC
  db.mDay = new Uint16Array(n);    // day index of send time
  db.mS = new Uint16Array(n);      // sender (person slot)
  db.mR = new Uint16Array(n);      // recipient (person slot)
  db.mCh = new Uint8Array(n);      // 0 direct, 1 renewal-monitor
  db.mTopic = new Uint8Array(n);   // index into TOPIC_LABELS
  db.mLoc = new Int8Array(n);      // mentioned place (location slot) or -1
  db.mText = new Uint16Array(n);   // index into texts.json
  for (let i = 0; i < n; i++) {
    const f = lines[i + 1].split(",");
    const ts = +f[1];
    db.mN[i] = +f[0];
    db.mTs[i] = ts;
    db.mDay[i] = Math.floor((ts - T0) / DAY);
    db.mS[i] = db.personIndex.get(f[2]);
    db.mR[i] = db.personIndex.get(f[3]);
    db.mCh[i] = +f[4];
    db.mTopic[i] = +f[5];
    db.mLoc[i] = f[6] ? db.locIndex.get(f[6]) : -1;
    db.mText[i] = +f[7];
  }
  // Messages are in time order, so dayStart[d] = first message on or after day d
  // lets a date range be read as one contiguous slice.
  db.dayStart = new Uint32Array(NDAYS + 1);
  for (let d = 0, i = 0; d <= NDAYS; d++) {
    while (i < n && db.mDay[i] < d) i++;
    db.dayStart[d] = i;
  }

  // ---- trips, shipments, events, attendance
  db.trips = d3.csvParse(raw["trips.csv"], r => ({
    id: r.trip_id, p: db.personIndex.get(r.person_id),
    o: db.locIndex.get(r.origin_id), d: db.locIndex.get(r.destination_id),
    dep: isoToDay(r.depart), arr: isoToDay(r.arrive), purpose: r.purpose,
  }));
  db.shipments = d3.csvParse(raw["shipments.csv"], r => ({
    id: r.shipment_id, o: db.locIndex.get(r.origin_id), d: db.locIndex.get(r.destination_id),
    dis: isoToDay(r.dispatch), rec: isoToDay(r.receipt), purpose: r.purpose, qty: +r.quantity,
  }));
  db.events = d3.csvParse(raw["events.csv"], r => ({
    id: r.event_id, loc: db.locIndex.get(r.location_id), day: isoToDay(r.date),
    kind: r.kind, status: r.status, attendees: [],
  }));
  const eventById = new Map(db.events.map(e => [e.id, e]));
  const attendance = d3.csvParse(raw["attendance.csv"]);
  for (const r of attendance) eventById.get(r.event_id).attendees.push(db.personIndex.get(r.person_id));
  db.nCheckins = attendance.length;

  // ---- integrity: what we loaded must match what the preprocessing script wrote
  const s = db.manifest.summary;
  const checks = [
    ["messages", n, s.messages], ["people", N - db.pSvc.reduce((a, b) => a + b, 0), s.people],
    ["service accounts", db.pSvc.reduce((a, b) => a + b, 0), s.service_accounts],
    ["trips", db.trips.length, s.trips], ["shipments", db.shipments.length, s.shipments],
    ["events", db.events.length, s.events], ["check-ins", db.nCheckins, s.checkins],
    ["memberships", db.memberships.length, s.memberships],
  ];
  const unsorted = db.mDay.some((d, i) => i > 0 && d < db.mDay[i - 1]);
  // the compact arrays have fixed capacities; a larger dataset must be flagged, not silently wrapped
  const capacity = [
    [db.texts.length <= 65535, "more than 65,535 distinct texts (mText is 16-bit)"],
    [N <= 65535, "more than 65,535 accounts (mS/mR are 16-bit)"],
    [db.locations.length <= 64, "more than 64 cities (flow keys and mLoc assume fewer)"],
    [db.units.length <= 255 && db.institutes.length <= 255, "more than 255 units or institutes (8-bit)"],
  ];
  db.integrity = {
    problems: [
      ...checks.filter(([, got, want]) => got !== want).map(([k, got, want]) => `${k}: loaded ${got}, manifest ${want}`),
      ...(unsorted ? ["messages are not in time order"] : []),
      ...capacity.filter(([ok]) => !ok).map(([, msg]) => msg),
    ],
  };
  db.timing = { fetchMs: tFetched - t0, parseMs: performance.now() - tFetched };
  return db;
}
