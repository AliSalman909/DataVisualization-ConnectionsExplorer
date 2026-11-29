/* 4.1 Filter rules. Every view gets its rows through these functions, so a filter
   means the same thing everywhere:
   - dates:        messages by send time, trips by arrival (or departure), shipments by receipt
                   (or dispatch), events by event date
   - account type: messages only (by the sender's account)
   - topic:        messages only
   - organization: messages with either endpoint in the branch; trips by its people; event check-ins
   - project:      messages sent / trips made / check-ins by members while their membership is active
   - country/tier: trip and shipment destinations, event venues */
import { NDAYS, TOPIC_LABELS, rangeLabel } from "./util.js";

/** Units belonging to an org branch, as a 0/1 mask over db.units (null = no filter). */
export function unitMask(db, orgId) {
  if (!orgId) return null;
  const mask = new Uint8Array(db.units.length);
  const mark = id => {
    const org = db.orgById.get(id);
    if (org.level === "unit") mask[db.unitIndex.get(id)] = 1;
    else for (const child of db.children.get(id) || []) mark(child.id);
  };
  mark(orgId);
  return mask;
}

export function activeOn(intervals, day) {
  if (!intervals) return false;
  for (const [start, end] of intervals) if (day >= start && day < end) return true;
  return false;
}

/** Predicate over message index i for every filter except dates. */
export function messageTest(db, st) {
  const { mS, mR, mTopic, mDay, pSvc, pUnit } = db;
  const account = st.account, topic = st.topic;
  const mask = unitMask(db, st.org);
  const members = st.project >= 0 ? db.projIntervals[st.project] : null;
  const fellows = st.project >= 0 && st.projectFellow ? db.projMember[st.project] : null;
  const sel = st.selection?.kind === "messages" ? st.selection.test : null;
  return i => {
    const s = mS[i];
    if (account !== "all" && (pSvc[s] === 1) !== (account === "service")) return false;
    if (topic >= 0 && mTopic[i] !== topic) return false;
    if (mask && !mask[pUnit[s]] && !mask[pUnit[mR[i]]]) return false;
    if (members && !activeOn(members[s], mDay[i])) return false;
    if (fellows && !fellows[mR[i]]) return false;
    if (sel && !sel(i)) return false;
    return true;
  };
}

/** Directed sender-group x recipient-group message counts in the date window (selection ignored).
 *  level "institute" -> 12x12, "unit" -> 24x24; cell [from * G + to]. */
export function messageMatrix(db, st, level) {
  const test = messageTest(db, { ...st, selection: null });
  const grp = level === "unit" ? db.pUnit : db.pInst;
  const G = level === "unit" ? db.units.length : db.institutes.length;
  const m = new Float64Array(G * G);
  const { mS, mR } = db;
  for (let i = db.dayStart[st.range[0]], hi = db.dayStart[st.range[1]]; i < hi; i++) {
    if (test(i)) m[grp[mS[i]] * G + grp[mR[i]]]++;
  }
  return { G, m };
}

/** Distinct people with an active project membership on one day, per unit.
 *  perProject[p][u] = members of project p in unit u; union[u] = people in u on any project.
 *  Every person belongs to exactly one unit, so summing units gives exact distinct
 *  counts for institutes and consortia too. */
export function projectSnapshot(db, day) {
  const U = db.units.length;
  const active = db.projects.map(() => new Uint8Array(db.nPeople));
  for (const m of db.memberships) if (m.s <= day && day < m.e) active[m.proj][m.p] = 1;
  const perProject = db.projects.map(() => new Uint32Array(U));
  const union = new Uint32Array(U);
  for (let i = 0; i < db.nPeople; i++) {
    let any = 0;
    for (let p = 0; p < active.length; p++) if (active[p][i]) { perProject[p][db.pUnit[i]]++; any = 1; }
    if (any) union[db.pUnit[i]]++;
  }
  return { perProject, union };
}

/** Messages per day for the whole year (dates ignored), split by sender type. */
export function dailyMessageCounts(db, st) {
  const test = messageTest(db, st);
  const human = new Float64Array(NDAYS), service = new Float64Array(NDAYS);
  const { mS, mDay, pSvc } = db;
  for (let i = 0; i < db.nMsg; i++) if (test(i)) (pSvc[mS[i]] ? service : human)[mDay[i]]++;
  return { human, service };
}

/** Indices of messages inside the active dates (and optional text mask). */
export function messagesInRange(db, st, textMask = null) {
  const test = messageTest(db, st);
  const lo = db.dayStart[st.range[0]], hi = db.dayStart[st.range[1]];
  const out = [];
  for (let i = lo; i < hi; i++) if (test(i) && (!textMask || textMask[db.mText[i]])) out.push(i);
  return out;
}

export function placeTest(db, st) {
  if (st.country < 0 && !st.tier) return null;
  return li => {
    const loc = db.locations[li];
    return (st.country < 0 || loc.country === st.country) && (!st.tier || loc.tier === st.tier);
  };
}

/** Who passes the organization + project filters on a given day (null = no person filter). */
export function personTest(db, st) {
  const mask = unitMask(db, st.org);
  const members = st.project >= 0 ? db.projIntervals[st.project] : null;
  if (!mask && !members) return null;
  return (p, day) => (!mask || mask[db.pUnit[p]] === 1) && (!members || activeOn(members[p], day));
}

export const DATE_LABEL = { arr: "arrival", dep: "departure", rec: "receipt", dis: "dispatch" };

/** Trips in the date window by the chosen anchor (arrival by default). */
export function tripsFiltered(db, st) {
  const [a, b] = st.range;
  const when = st.tripDate === "dep" ? "dep" : "arr";
  const who = personTest(db, st), place = placeTest(db, st);
  const sel = st.selection?.kind === "trips" ? st.selection.test : null;
  return db.trips.filter(t => t[when] >= a && t[when] < b && (!who || who(t.p, t[when]))
    && (!place || place(t.d)) && (!sel || sel(t)));
}

/** Shipments in the date window by the chosen anchor (receipt by default). */
export function shipmentsFiltered(db, st) {
  const [a, b] = st.range;
  const when = st.shipDate === "dis" ? "dis" : "rec";
  const place = placeTest(db, st);
  const sel = st.selection?.kind === "shipments" ? st.selection.test : null;
  return db.shipments.filter(s => s[when] >= a && s[when] < b && (!place || place(s.d)) && (!sel || sel(s)));
}

/** What a map line's weight counts, for the current mode. Trips and shipments are never mixed. */
export function flowMeasure(st) {
  if (st.mapMode === "trips") {
    return st.tripMeasure === "travellers"
      ? { key: "travellers", unit: "distinct travellers", value: f => f.travellers }
      : { key: "legs", unit: "trip legs", value: f => f.count };
  }
  return st.shipMeasure === "consignments"
    ? { key: "consignments", unit: "consignments", value: f => f.count }
    : { key: "units", unit: "equipment units", value: f => f.units };
}

/** Rows the map draws: current filters, but not the current selection (that only highlights). */
export function flowRows(db, st) {
  const s = { ...st, selection: null };
  return st.mapMode === "trips" ? tripsFiltered(db, s) : shipmentsFiltered(db, s);
}

/** Group rows into origin -> destination flows at city or country level. */
export function aggregateFlows(db, st, rows) {
  const country = st.mapLevel === "country";
  const key = i => (country ? db.locations[i].country : i);
  const pairs = new Map();
  for (const r of rows) {
    const a = key(r.o), b = key(r.d), k = a * 64 + b;
    let f = pairs.get(k);
    if (!f) pairs.set(k, (f = { a, b, count: 0, units: 0, people: new Set() }));
    f.count++;
    if (r.qty) f.units += r.qty;
    if (r.p !== undefined) f.people.add(r.p);
  }
  const measure = flowMeasure(st);
  return [...pairs.values()].map(f => {
    const flow = { a: f.a, b: f.b, count: f.count, units: f.units, travellers: f.people.size };
    flow.w = measure.value(flow);
    return flow;
  });
}

export function eventsFiltered(db, st) {
  const [a, b] = st.range;
  const place = placeTest(db, st);
  const sel = st.selection?.kind === "events" ? st.selection.test : null;
  return db.events.filter(e => e.day >= a && e.day < b && (!place || place(e.loc)) && (!sel || sel(e)));
}

/** Q1 project comparison for one date window (rates per member per 30 days of ACTIVE membership).
 *  Rows J01..Jn plus a "no project" baseline (people never listed on a project; service accounts excluded).
 *  - messages: sent by a member while active (sender's day inside [start, end))
 *  - fellow share: of those, recipient listed as a member of the same project in 2025
 *  - baseline: share of no-project people's messages that go to that project's members
 *  - trips: legs by a member while active, dated by the trip date anchor
 *  Options drop people from the counts: Meridian Lab + Dispatch Exchange staff (high-volume
 *  institutes) and/or people on 2+ projects. Topic and organization filters apply (organization =
 *  sender's / traveller's unit). */
export function projectComparison(db, st, { exclBig = false, exclMulti = false, range = st.range } = {}) {
  const [a, b] = range, P = db.projects.length, days = b - a;
  const big = new Set(["I01", "I10"].map(id => db.instIndex.get(id)));
  const mask = unitMask(db, st.org);
  const nProj = new Uint8Array(db.nPeople);
  for (let p = 0; p < P; p++) for (let i = 0; i < db.nPeople; i++) nProj[i] += db.projMember[p][i];
  const out = i => db.pSvc[i] === 1 || (exclBig && big.has(db.pInst[i])) || (exclMulti && nProj[i] > 1) || (mask && !mask[db.pUnit[i]]);

  const memberDays = new Float64Array(P), members = db.projects.map(() => new Set());
  for (const m of db.memberships) {
    if (out(m.p)) continue;
    const d = Math.min(m.e, b) - Math.max(m.s, a);
    if (d > 0) { memberDays[m.proj] += d; members[m.proj].add(m.p); }
  }
  let nonMembers = 0;
  for (let i = 0; i < db.nPeople; i++) if (!out(i) && nProj[i] === 0) nonMembers++;

  const msgs = new Float64Array(P), fellow = new Float64Array(P), nmTo = new Float64Array(P);
  let nm = 0;
  for (let i = db.dayStart[a], hi = db.dayStart[b]; i < hi; i++) {
    if (st.topic >= 0 && db.mTopic[i] !== st.topic) continue;
    const s = db.mS[i];
    if (out(s)) continue;
    const r = db.mR[i];
    if (nProj[s] === 0) {
      nm++;
      for (let p = 0; p < P; p++) if (db.projMember[p][r]) nmTo[p]++;
      continue;
    }
    for (let p = 0; p < P; p++) {
      if (activeOn(db.projIntervals[p][s], db.mDay[i])) { msgs[p]++; if (db.projMember[p][r]) fellow[p]++; }
    }
  }

  const when = st.tripDate === "dep" ? "dep" : "arr";
  const legs = new Float64Array(P), trav = db.projects.map(() => new Set()), nmTrav = new Set();
  let nmLegs = 0;
  for (const t of db.trips) {
    const d = t[when];
    if (d < a || d >= b || out(t.p)) continue;
    if (nProj[t.p] === 0) { nmLegs++; nmTrav.add(t.p); continue; }
    for (let p = 0; p < P; p++) if (activeOn(db.projIntervals[p][t.p], d)) { legs[p]++; trav[p].add(t.p); }
  }

  const rate = (n, md) => (md > 0 ? (30 * n) / md : NaN);
  const rows = db.projects.map((proj, p) => ({
    key: proj.id, label: proj.name, project: p, members: members[p].size, memberDays: memberDays[p],
    msgs: msgs[p], m30: rate(msgs[p], memberDays[p]), fellow: fellow[p], fellowShare: msgs[p] ? fellow[p] / msgs[p] : NaN,
    baseline: nm ? nmTo[p] / nm : NaN, legs: legs[p], travellers: trav[p].size, t30: rate(legs[p], memberDays[p]),
  }));
  rows.push({
    key: "none", label: "No project", project: -1, members: nonMembers, memberDays: nonMembers * days,
    msgs: nm, m30: rate(nm, nonMembers * days), fellow: NaN, fellowShare: NaN, baseline: NaN,
    legs: nmLegs, travellers: nmTrav.size, t30: rate(nmLegs, nonMembers * days),
  });
  return rows;
}

/** Spearman rank correlation (average ranks for ties), as pandas computes it. */
export function spearman(x, y) {
  const rank = v => {
    const order = v.map((val, i) => [val, i]).sort((p, q) => p[0] - q[0]);
    const r = new Array(v.length);
    for (let i = 0; i < order.length;) {
      let j = i;
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
      for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(x), ry = rank(y);
  const mx = d3.mean(rx), my = d3.mean(ry);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < rx.length; i++) {
    sxy += (rx[i] - mx) * (ry[i] - my); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** Q2 city comparison: per city, trip legs (trip date anchor), equipment units (shipment anchor)
 *  and check-ins at confirmed events (event date), for the cities passing the place filters.
 *  The three measures are kept separate and compared by rank, never added together. */
export function cityComparison(db, st) {
  const s = { ...st, selection: null };
  const place = placeTest(db, st);
  const who = personTest(db, st);
  const rows = db.locations.map((l, i) => ({ loc: i, name: l.name, tier: l.tier, country: l.country,
    legs: 0, travellers: new Set(), units: 0, consignments: 0, events: 0, checkins: 0 }));
  for (const t of tripsFiltered(db, s)) { rows[t.d].legs++; rows[t.d].travellers.add(t.p); }
  for (const sh of shipmentsFiltered(db, s)) { rows[sh.d].units += sh.qty; rows[sh.d].consignments++; }
  for (const e of eventsFiltered(db, s)) {
    if (e.status !== "confirmed") continue;
    rows[e.loc].events++;
    rows[e.loc].checkins += who ? e.attendees.filter(p => who(p, e.day)).length : e.attendees.length;
  }
  const shown = rows.filter(r => !place || place(r.loc)).map(r => ({ ...r, travellers: r.travellers.size }));
  const col = k => shown.map(r => r[k]);
  return {
    rows: shown,
    rho: { legsUnits: spearman(col("legs"), col("units")), legsCheckins: spearman(col("legs"), col("checkins")),
      unitsCheckins: spearman(col("units"), col("checkins")) },
  };
}

/** Human-readable list of active filters, for scope lines and empty states. */
export function describeFilters(db, st, { includeDates = true, includePlaces = true, selectionKinds = null } = {}) {
  const out = [];
  if (includeDates && !(st.range[0] === 0 && st.range[1] === NDAYS)) out.push(rangeLabel(st.range));
  if (st.account !== "all") out.push(st.account === "human" ? "people only" : "service accounts only");
  if (st.topic >= 0) out.push(`topic: ${TOPIC_LABELS[st.topic]}`);
  if (st.org) out.push(`organization: ${db.orgById.get(st.org).name}`);
  if (st.project >= 0) out.push(`project: ${db.projects[st.project].name} members${st.projectFellow ? ", messages to fellow members" : ""}`);
  if (includePlaces && st.country >= 0) out.push(`country: ${db.countries[st.country].name}`);
  if (includePlaces && st.tier) out.push(`${st.tier} cities`);
  if (st.selection && (!selectionKinds || selectionKinds.includes(st.selection.kind))) out.push(`selection: ${st.selection.label}`);
  return out;
}
