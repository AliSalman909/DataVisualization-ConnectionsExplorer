// Runs the dashboard's own loading and filter code (platform/js/data.js, query.js)
// in Node and compares its counts with values computed independently from the raw
// CSVs with pandas. A mismatch means a filter rule in the platform is wrong.
//
//   node --no-warnings analysis/check_platform.mjs
//
// Expected values: computed from Assignment-3-Dataset/data with pandas
// (see the plan figures in analysis/plan_checks.py for the project and city ones).
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const platform = path.join(here, "..", "platform");
globalThis.d3 = createRequire(import.meta.url)(path.join(platform, "vendor", "d3.v7.min.js"));
globalThis.fetch = async file => ({ ok: true, text: () => readFile(file, "utf8") });

const { loadData } = await import("../platform/js/data.js");
const { DEFAULTS } = await import("../platform/js/state.js");
const q = await import("../platform/js/query.js");
const { isoToDay } = await import("../platform/js/util.js");

const t0 = performance.now();
const db = await loadData(path.join(platform, "data") + path.sep);
const loadMs = performance.now() - t0;

const st = patch => ({ ...DEFAULTS, ...patch });
const day = iso => isoToDay(iso);
const msgs = patch => q.messagesInRange(db, st(patch)).length;
const trips = patch => q.tripsFiltered(db, st(patch)).length;
const proj = id => db.projIndex.get(id);
const H1 = [0, day("2025-07-01")], H2 = [day("2025-07-01"), 365];
const daily = q.dailyMessageCounts(db, st({}));

const checks = [
  ["all messages", msgs({}), 218291],
  ["people messages", msgs({ account: "human" }), 205801],
  ["service-account messages", msgs({ account: "service" }), 12490],
  ["timeline daily counts add up (people)", daily.human.reduce((a, b) => a + b, 0), 205801],
  ["service messages 25-31 Aug", msgs({ account: "service", range: [day("2025-08-25"), day("2025-09-01")] }), 6762],
  ["people messages in July", msgs({ account: "human", range: [day("2025-07-01"), day("2025-08-01")] }), 17204],
  ["messages with an end in Dispatch Exchange (I10)", msgs({ org: "I10" }), 43905],
  ["repair-passport messages", msgs({ topic: 3 }), 6883],
  ["J01 messages sent while active", msgs({ project: proj("J01") }), 9193],
  ["J02 messages sent while active", msgs({ project: proj("J02") }), 8676],
  ["J03 messages sent while active", msgs({ project: proj("J03") }), 4279],
  ["J04 messages sent while active", msgs({ project: proj("J04") }), 3947],
  ["all trip legs", trips({}), 13618],
  ["trip legs into Port Alder", q.tripsFiltered(db, st({ selection: { kind: "trips", label: "", test: t => t.d === db.locIndex.get("L01") } })).length, 2257],
  ["trip legs into Orvessa", trips({ country: db.countryIndex.get("C01") }), 4057],
  ["trip legs arriving H1 at secondary cities", trips({ tier: "secondary", range: H1 }), 2217],
  ["trip legs by Meridian Lab (I01) people", trips({ org: "I01" }), 1123],
  ["J02 trip legs while active", trips({ project: proj("J02") }), 782],
  ["equipment units", d3.sum(q.shipmentsFiltered(db, st({})), s => s.qty), 11651],
  ["units received H2 at secondary cities", d3.sum(q.shipmentsFiltered(db, st({ tier: "secondary", range: H2 })), s => s.qty), 4200],
  ["events held H2", q.eventsFiltered(db, st({ range: H2 })).length, 19],
  ["check-ins at events held H2", d3.sum(q.eventsFiltered(db, st({ range: H2 })), e => e.attendees.length), 596],
  ["integrity problems", db.integrity.problems.length, 0],
  // date anchors
  ["trip legs departing H1", trips({ tripDate: "dep", range: H1 }), 6600],
  ["trip legs arriving H1", trips({ range: H1 }), 6597],
  ["units dispatched H2", d3.sum(q.shipmentsFiltered(db, st({ shipDate: "dis", range: H2 })), s => s.qty), 5945],
  ["units received H2", d3.sum(q.shipmentsFiltered(db, st({ range: H2 })), s => s.qty), 6055],
  // map flows (aggregateFlows is what the map draws)
  ...(() => {
    const cityLegs = st({ mapMode: "trips", mapLevel: "city" });
    const flowsCity = q.aggregateFlows(db, cityLegs, q.flowRows(db, cityLegs));
    const wp = flowsCity.find(f => f.a === db.locIndex.get("L02") && f.b === db.locIndex.get("L01"));
    const country = st({ mapMode: "trips", mapLevel: "country" });
    const flowsCountry = q.aggregateFlows(db, country, q.flowRows(db, country));
    const orv = db.countryIndex.get("C01");
    const ships = st({ mapMode: "shipments", mapLevel: "city" });
    const flowsShip = q.aggregateFlows(db, ships, q.flowRows(db, ships));
    const intoPA = d3.sum(flowsShip.filter(f => f.b === db.locIndex.get("L01")), f => f.w);
    return [
      ["map: Wrenford → Port Alder trip legs", wp.w, 700],
      ["map: Wrenford → Port Alder distinct travellers", wp.travellers, 689],
      ["map: city-level trip flows (origin-destination pairs)", flowsCity.length, 536],
      ["map: country-level trip flows", flowsCountry.length, 36],
      ["map: trip legs within Orvessa", flowsCountry.find(f => f.a === orv && f.b === orv).w, 3672],
      ["map: equipment units into Port Alder", intoPA, 1138],
      ["map: shipment flows", flowsShip.length, 138],
    ];
  })(),
  // network matrix (messageMatrix is what the matrix draws; all accounts, full year)
  ...(() => {
    const inst = q.messageMatrix(db, st({}), "institute");
    const unit = q.messageMatrix(db, st({}), "unit");
    const I = id => db.instIndex.get(id), U = id => db.unitIndex.get(id);
    const diag = ({ G, m }) => { let s = 0; for (let a = 0; a < G; a++) s += m[a * G + a]; return s; };
    return [
      ["matrix: Meridian Lab → Dispatch Exchange", inst.m[I("I01") * inst.G + I("I10")], 288],
      ["matrix: Dispatch Exchange → North Mere College", inst.m[I("I10") * inst.G + I("I05")], 692],
      ["matrix: messages inside one institute", diag(inst), 176280],
      ["matrix: Dispatch Exchange Methods → Operations (units)", unit.m[U("U19") * unit.G + U("U20")], 4031],
      ["matrix: messages inside one unit", diag(unit), 133372],
      ["matrix: all cells add up to all messages", inst.m.reduce((a, b) => a + b, 0), 218291],
    ];
  })(),
  // organization tree: distinct active members on a snapshot day (projectSnapshot is what the tree shows)
  ...(() => {
    const sum = a => a.reduce((s, v) => s + v, 0);
    const i10 = db.units.map((u, k) => (u.parent_id === "I10" ? k : -1)).filter(k => k >= 0);
    const dec = q.projectSnapshot(db, day("2025-12-31")), aug = q.projectSnapshot(db, day("2025-08-01"));
    const j = id => proj(id);
    return [
      ["tree 31 Dec: J01 / J02 / J03 / J04 members", db.projects.map((p, k) => sum(dec.perProject[k])).join("/"), "971/1053/552/478"],
      ["tree 31 Dec: people on any project", sum(dec.union), 2816],
      ["tree 31 Dec: Dispatch Exchange J04 members", d3.sum(i10, u => dec.perProject[j("J04")][u]), 47],
      ["tree 31 Dec: Dispatch Exchange on any project", d3.sum(i10, u => dec.union[u]), 253],
      ["tree 1 Aug: people on any project", sum(aug.union), 3031],
      ["tree 1 Aug: J02 members", sum(aug.perProject[j("J02")]), 1140],
    ];
  })(),
  // comparison panel, Q1: must reproduce docs/investigation-plan.md (analysis/plan_checks.py)
  ...(() => {
    const fmt = (rows, keys) => rows.map(r => keys.map(([k, d]) => (k.endsWith("Share") || k === "baseline" ? (100 * r[k]).toFixed(2) : r[k].toFixed(d))).join(" ")).join(" | ");
    const full = q.projectComparison(db, st({}));
    const big = q.projectComparison(db, st({}), { exclBig: true });
    const multi = q.projectComparison(db, st({}), { exclMulti: true });
    const h1 = q.projectComparison(db, st({}), { range: H1 }), h2 = q.projectComparison(db, st({}), { range: H2 });
    return [
      ["Q1 msgs/member/30d J01..J04, none", fmt(full, [["m30", 3]]), "0.734 | 0.729 | 0.716 | 0.637 | 0.705"],
      ["Q1 % to fellow members J01..J04", fmt(full.slice(0, 4), [["fellowShare"]]), "5.09 | 4.79 | 2.55 | 2.05"],
      ["Q1 no-project baseline % J01..J04", fmt(full.slice(0, 4), [["baseline"]]), "4.61 | 4.68 | 2.61 | 1.94"],
      ["Q1 trip legs/member/30d J01..J04, none", fmt(full, [["t30", 4]]), "0.0495 | 0.0657 | 0.0414 | 0.0439 | 0.0459"],
      ["Q1 no-project people", full[4].members, 20969],
      ["Q1 msgs/30d excluding I01+I10 J01..J04, none", fmt(big, [["m30", 3]]), "0.623 | 0.586 | 0.603 | 0.480 | 0.579"],
      ["Q1 legs/30d excluding multi-project J01..J04", fmt(multi.slice(0, 4), [["t30", 4]]), "0.0467 | 0.0657 | 0.0405 | 0.0429"],
      ["Q1 J02 legs/30d H1 -> H2", `${h1[1].t30.toFixed(4)} -> ${h2[1].t30.toFixed(4)}`, "0.0481 -> 0.0793"],
    ];
  })(),
  // comparison panel, Q2: Spearman rank agreement between city measures (plan section Q2.5)
  ...(() => {
    const r = (s, k) => q.cityComparison(db, st(s)).rho[k].toFixed(2);
    const all = q.cityComparison(db, st({}));
    return [
      ["Q2 rho all cities: legs~units, legs~check-ins, units~check-ins", `${r({}, "legsUnits")} ${r({}, "legsCheckins")} ${r({}, "unitsCheckins")}`, "0.62 0.05 0.13"],
      ["Q2 rho secondary cities", `${r({ tier: "secondary" }, "legsUnits")} ${r({ tier: "secondary" }, "legsCheckins")} ${r({ tier: "secondary" }, "unitsCheckins")}`, "0.13 0.27 0.53"],
      ["Q2 rho legs~units H1 all / secondary", `${r({ range: H1 }, "legsUnits")} ${r({ range: H1, tier: "secondary" }, "legsUnits")}`, "0.59 0.06"],
      ["Q2 rho legs~units H2 all / secondary", `${r({ range: H2 }, "legsUnits")} ${r({ range: H2, tier: "secondary" }, "legsUnits")}`, "0.41 -0.12"],
      ["Q2 confirmed check-ins (drill excluded)", d3.sum(all.rows, x => x.checkins), 1255],
    ];
  })(),
  // Q1: messages from project members (while active) to fellow members
  ["J02 messages to fellow members", msgs({ project: proj("J02"), projectFellow: true }), 416],
  ["J04 messages to fellow members", msgs({ project: proj("J04"), projectFellow: true }), 81],
];

let failed = 0;
for (const [name, got, want] of checks) {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${got}${ok ? "" : ` (expected ${want})`}`);
}

// rough interaction cost: the work one filter change triggers
const t1 = performance.now();
q.dailyMessageCounts(db, st({ org: "I10", topic: 0 }));
q.messagesInRange(db, st({ org: "I10", topic: 0, range: H1 }));
q.tripsFiltered(db, st({ org: "I10", range: H1 }));
console.log(`\nload + parse ${loadMs.toFixed(0)} ms · one filter recompute ${(performance.now() - t1).toFixed(0)} ms (Node, no rendering)`);
console.log(failed ? `${failed} check(s) FAILED` : `All ${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
