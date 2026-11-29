/* 4.1 Shared filter state.
   One object holds every filter and selection. Views never talk to each other
   directly: they call setState(), and every subscribed view re-renders from the
   same state, so all numbers on screen describe the same slice of the data. */
import { NDAYS } from "./util.js";

export const DEFAULTS = Object.freeze({
  range: [0, NDAYS],  // active dates as day indices [start, end)
  pinned: null,       // comparison period A, [start, end) or null
  account: "all",     // all | human | service
  topic: -1,          // -1 = all topics, else index into TOPIC_LABELS
  org: "",            // consortium / institute / unit id, "" = all
  project: -1,        // -1 = everyone, else project index (members while active)
  projectFellow: false, // with a project: only messages whose recipient is also a member of it
  country: -1,        // -1 = all countries (place filters)
  tier: "",           // "" | hub | secondary
  selection: null,    // { kind: messages|trips|shipments|events, label, test(row) } from a linked view
  snapshot: 364,      // organization tree: day whose active project memberships are counted (2025-12-31)
  search: "",         // evidence panel text search
  tab: "messages",    // evidence panel tab
  smooth: false,      // timeline: daily values or 7-day average
  // measure definitions (kept on reset)
  tripDate: "arr",    // trips dated by arrival (arr) or departure (dep)
  shipDate: "rec",    // shipments dated by receipt (rec) or dispatch (dis)
  // map display (kept on reset)
  mapMode: "trips",   // trips | shipments: never combined into one weight
  mapLevel: "city",   // city | country
  tripMeasure: "legs",      // legs | travellers
  shipMeasure: "units",     // units | consignments
  topN: 40,           // largest flows drawn; the rest stay in the evidence list
  showEvents: true,   // event venue rings on the map
  mapSpread: false,   // spread each country's cities around its centre (schematic) for legibility
  // network display (kept on reset)
  netLevel: "institute", // institute | unit
  compareTab: "projects", // comparison panel: projects (Q1) | cities (Q2)
  resetSeq: 0,        // increases on every Reset so views can drop pending input (e.g. a typed search)
  view: "compare",    // which view is shown between timeline and evidence: compare | map | network | tree
});

/** Display preferences and measure definitions that "Reset all filters" keeps. */
const KEEP_ON_RESET = ["tab", "smooth", "tripDate", "shipDate", "mapMode", "mapLevel", "tripMeasure", "shipMeasure", "topN", "showEvents", "mapSpread", "netLevel", "compareTab", "view"];

export const state = { ...DEFAULTS };
const subscribers = [];

export function subscribe(fn) {
  subscribers.push(fn);
}

const sameRange = (a, b) => a === b || (a && b && a[0] === b[0] && a[1] === b[1]);

/** Apply a patch; notify every view once with the set of keys that actually changed. */
export function setState(patch) {
  // "to fellow members" only means something with a project chosen: clearing the project
  // from any view (sidebar, tree, comparison table) also clears it
  if (patch.project === -1 && (state.projectFellow || patch.projectFellow)) patch = { ...patch, projectFellow: false };
  const changed = new Set();
  for (const [key, value] of Object.entries(patch)) {
    const same = key === "range" || key === "pinned" ? sameRange(state[key], value) : state[key] === value;
    if (!same) {
      state[key] = value;
      changed.add(key);
    }
  }
  if (!changed.size) return;
  const t = performance.now();
  for (const fn of subscribers) fn(changed);
  const ms = performance.now() - t;
  document.dispatchEvent(new CustomEvent("gce:update", { detail: { ms, changed: [...changed] } }));
}

/** Reset filters and selection; keep display preferences and measure definitions. */
export function resetState() {
  const keep = Object.fromEntries(KEEP_ON_RESET.map(k => [k, state[k]]));
  setState({ ...DEFAULTS, ...keep, resetSeq: state.resetSeq + 1 });
}
