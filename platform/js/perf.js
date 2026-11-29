/* 4.8 Timing test. Runs a fixed sequence of typical interactions and measures each one
   from the state change until the browser has painted the result (two animation frames),
   so the figure includes filtering, D3 re-rendering and layout. Load timings come from
   data.js / main.js. Results are shown in a dialog and logged to the console. */
import { state, setState, resetState } from "./state.js";
import { el, fmtInt } from "./util.js";

const painted = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

function steps(db) {
  const I = id => db.instIndex.get(id);
  return [
    ["Timeline: select H1 (date range)", () => setState({ range: [0, 181] })],
    ["Timeline: pin H1 as A, select H2", () => { setState({ pinned: [0, 181] }); setState({ range: [181, 365] }); }],
    ["Sidebar: organization = Dispatch Exchange", () => setState({ org: "I10" })],
    ["Sidebar: project = J04 members", () => setState({ project: db.projIndex.get("J04") })],
    ["Sidebar: topic = methods", () => setState({ topic: 0 })],
    ["Reset all filters", () => resetState()],
    ["Map: switch to shipments", () => setState({ mapMode: "shipments", tab: "shipments" })],
    ["Map: group by country", () => setState({ mapLevel: "country" })],
    ["Map: back to trips by city", () => setState({ mapMode: "trips", mapLevel: "city", tab: "trips" })],
    ["Map: select Port Alder (records into it)", () => setState({ tab: "trips", selection: {
      kind: "trips", map: { type: "city", level: "city", a: db.locIndex.get("L01"), dir: "in" },
      label: "Trip legs into Port Alder", test: t => t.d === db.locIndex.get("L01") } })],
    ["Network: select Meridian Lab → Dispatch Exchange", () => setState({ tab: "messages", selection: {
      kind: "messages", net: { level: "institute", a: I("I01"), b: I("I10") }, label: "Messages Meridian Lab → Dispatch Exchange",
      test: i => db.pInst[db.mS[i]] === I("I01") && db.pInst[db.mR[i]] === I("I10") } })],
    ["Network: unit level (24×24)", () => setState({ netLevel: "unit", selection: null })],
    ["Tree: snapshot 1 Jul", () => setState({ snapshot: 181 })],
    ["Questions: Question 2 cities tab", () => setState({ compareTab: "cities" })],
    ["Evidence: search text 'calibration'", () => setState({ search: "calibration", tab: "messages" })],
    ["Reset all filters", () => resetState()],
  ];
}

export async function runTiming(db) {
  const saved = { ...state };
  const results = [];
  for (const [name, act] of steps(db)) {
    const t0 = performance.now();
    act();
    await painted();
    results.push({ name, ms: performance.now() - t0 });
  }
  // restore the user's view
  resetState();
  setState({ ...saved, selection: saved.selection });
  return results;
}

export function initTiming(db, button) {
  const dialog = el("dialog", { class: "timing-dialog", "aria-label": "Timing test" });
  document.body.append(dialog);
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Running…";
    const results = await runTiming(db);
    button.disabled = false;
    button.textContent = "Timing test";
    const t = db.timing, mb = Object.values(db.manifest.outputs).reduce((a, b) => a + b, 0) / 1e6;
    const med = d3.median(results, r => r.ms), max = d3.max(results, r => r.ms);
    const load = [
      ["Data files fetched (" + mb.toFixed(1) + " MB)", t.fetchMs], ["Parsed and indexed", t.parseMs],
      ["First render of all views", t.firstRenderMs], ["Page ready (since navigation start)", t.readyMs],
    ];
    const text = [
      `Global Connections Explorer timing test, ${new Date().toISOString()}`,
      `Browser: ${navigator.userAgent}`, `Logical CPU cores: ${navigator.hardwareConcurrency ?? "?"}`,
      ...load.map(([k, v]) => `${k}: ${v.toFixed(0)} ms`),
      ...results.map(r => `${r.name}: ${r.ms.toFixed(0)} ms`),
      `Interactions: median ${med.toFixed(0)} ms, slowest ${max.toFixed(0)} ms`,
    ].join("\n");
    console.info("[GCE] timing test\n" + text);
    window.gceTiming = { load: Object.fromEntries(load), results, text };
    const copy = el("button", { type: "button", class: "btn btn-small", text: "Copy as text", onclick: () => navigator.clipboard?.writeText(text) });
    dialog.replaceChildren(
      el("h2", { text: "Timing test" }),
      el("p", { class: "hint", text: `Full dataset (${fmtInt(db.nMsg)} messages). Each interaction is timed from the click until the browser has painted the updated views.` }),
      el("table", { class: "stats-table" },
        el("thead", {}, el("tr", {}, el("th", { text: "Load" }), el("th", { class: "num", text: "ms" }))),
        el("tbody", {}, load.map(([k, v]) => el("tr", {}, el("td", { text: k }), el("td", { class: "num", text: v.toFixed(0) }))))),
      el("table", { class: "stats-table" },
        el("thead", {}, el("tr", {}, el("th", { text: "Interaction" }), el("th", { class: "num", text: "ms" }))),
        el("tbody", {}, results.map(r => el("tr", {}, el("td", { text: r.name }), el("td", { class: "num", text: r.ms.toFixed(0) }))),
          el("tr", { class: "change" }, el("th", { text: `Median / slowest` }), el("td", { class: "num", text: `${med.toFixed(0)} / ${max.toFixed(0)}` })))),
      el("div", { class: "dialog-actions" }, copy,
        el("button", { type: "button", class: "btn btn-small", text: "Close", onclick: () => dialog.close() })));
    dialog.showModal();
  });
}
