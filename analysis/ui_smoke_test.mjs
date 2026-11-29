// Browser smoke test: drives the running platform in headless Chrome (DevTools protocol),
// applies edge-case scenarios, and after each one checks
//   - no uncaught exceptions or console errors
//   - the views agree with each other on the same slice of data
//     (timeline table = network total = evidence messages tab; map panel = evidence trips/shipments tab;
//      comparison chart totals = evidence tabs)
//
//   1. cd platform && python -m http.server 8765
//   2. node --no-warnings analysis/ui_smoke_test.mjs [chrome.exe path]
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const URL_ = process.env.GCE_URL || "http://127.0.0.1:8765/";
const PORT = 9335;
const chrome = process.argv[2] || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), "gce-ui-"))}`,
  "--no-first-run", "--window-size=1440,1000", "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const json = async p => {
  for (let i = 0; i < 50; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(200); } }
  throw new Error("no DevTools endpoint");
};
const target = (await json("/json/list")).find(t => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map(), errors = [];
ws.addEventListener("message", ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map(a => a.value ?? a.description).join(" "));
});
const send = (method, params = {}) => new Promise(r => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async expr => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
await send("Runtime.enable");
await send("Page.enable");
await send("Page.navigate", { url: URL_ });
for (let i = 0; i < 150 && !(await ev("!!window.gce")); i++) await sleep(100);

// helpers injected into the page
await ev(`(async () => {
  const S = await import("${URL_}js/state.js");
  const num = t => +String(t ?? "").replace(/[^0-9.-]/g, "");
  const kv = (root, label) => { const k = [...root.querySelectorAll(".kv")].find(x => x.firstChild.textContent === label); return k ? num(k.lastChild.textContent) : null; };
  window.T = {
    set: p => S.setState(p), reset: () => S.resetState(), state: S.state,
    frame: () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))),
    read() {
      const tabs = Object.fromEntries([...document.querySelectorAll("#evidence .tab")].map((b, i) => [["messages", "trips", "shipments", "events"][i], num(b.lastChild.textContent)]));
      const statRow = [...document.querySelectorAll("#timeline .stats-table tbody tr")].find(r => /Selected|B \\(selected\\)/.test(r.firstChild.textContent));
      const heads = [...document.querySelectorAll("#timeline .stats-table thead th")].map(h => h.textContent);
      const cell = name => { const i = heads.indexOf(name); return i >= 0 && statRow ? num(statRow.children[i].textContent) : 0; };
      const net = document.querySelector("#network .net-info"), map = document.querySelector("#map .map-info");
      const heads2 = [...document.querySelectorAll("#compare .cc-sub")].map(t => num(t.textContent));
      return { tabs, timeline: cell("People msgs") + cell("Service msgs"), netTotal: kv(net, "Total"), netEmpty: !!net.querySelector(".empty-title"),
        mapLegs: kv(map, "Trip legs"), mapCons: kv(map, "Consignments"), mapEmpty: !!map.querySelector(".empty-title"),
        cc: heads2, mode: S.state.mapMode, sel: S.state.selection?.label || null, search: S.state.search, range: [...S.state.range] };
    },
  };
})()`);

const results = [];
async function scenario(name, js, checks = ["consistent"]) {
  const before = errors.length;
  await ev(`(async () => { ${js}; await T.frame(); })()`);
  await sleep(60);
  const r = await ev("T.read()");
  const problems = errors.slice(before);
  const noSel = !r.sel && !r.search;
  if (checks.includes("consistent") && noSel) {
    if (r.timeline !== r.tabs.messages) problems.push(`timeline ${r.timeline} != evidence messages ${r.tabs.messages}`);
    if (!r.netEmpty && r.netTotal !== r.tabs.messages) problems.push(`network ${r.netTotal} != evidence messages ${r.tabs.messages}`);
    if (r.netEmpty && r.tabs.messages !== 0) problems.push("network says empty but evidence has messages");
    if (r.mode === "trips" && !r.mapEmpty && r.mapLegs !== r.tabs.trips) problems.push(`map legs ${r.mapLegs} != evidence trips ${r.tabs.trips}`);
    if (r.mode === "shipments" && !r.mapEmpty && r.mapCons !== r.tabs.shipments) problems.push(`map consignments ${r.mapCons} != evidence shipments ${r.tabs.shipments}`);
    if (r.mapEmpty && (r.mode === "trips" ? r.tabs.trips : r.tabs.shipments) !== 0) problems.push("map says empty but evidence has rows");
  }
  for (const c of checks) if (typeof c === "function") { const msg = c(r); if (msg) problems.push(msg); }
  results.push([name, problems]);
  console.log(`${problems.length ? "FAIL" : "PASS"}  ${name}${problems.length ? "\n      " + problems.join("\n      ") : ""}`);
}

await scenario("initial load", "");
await scenario("single day (11 Apr)", "T.set({ range: [100, 101] })", ["consistent", r => (r.tabs.messages > 0 ? "" : "expected messages on one day")]);
await scenario("last day of year", "T.set({ range: [364, 365] })");
await scenario("first day of year", "T.set({ range: [0, 1] })");
await scenario("J03 in January (project starts 1 Mar): empty everywhere", "T.reset(); T.set({ range: [0, 31], project: 2 })",
  ["consistent", r => (r.tabs.messages === 0 && r.tabs.trips === 0 ? "" : `expected 0 messages/trips, got ${r.tabs.messages}/${r.tabs.trips}`)]);
await scenario("comparison Q1 with empty project window", "T.set({ compareTab: 'projects' })");
await scenario("comparison Q2 with empty project window", "T.set({ compareTab: 'cities' })");
await scenario("fellow-only filter, then project cleared elsewhere", "T.reset(); T.set({ project: 3, projectFellow: true }); T.set({ project: -1 })");
await scenario("fellow flag must not survive a project reset", "T.set({ project: 1 })");
const fellowLeft = await ev("T.state.projectFellow");
if (fellowLeft) results.push(["projectFellow cleared when project set to everyone", ["projectFellow stayed true after project = -1 and was re-applied to the next project"]]);
console.log(`${fellowLeft ? "FAIL" : "PASS"}  projectFellow cleared when project set to everyone`);
await scenario("country + hub filter, shipments by country", "T.reset(); T.set({ country: 0, tier: 'hub', mapMode: 'shipments', mapLevel: 'country' })");
await scenario("account = service only", "T.reset(); T.set({ account: 'service', mapMode: 'trips', mapLevel: 'city' })");
await scenario("topic + organization (unit level)", "T.reset(); T.set({ topic: 3, org: 'U07', netLevel: 'unit' })");
await scenario("map: select city, switch to shipments keeps it", `T.reset(); T.set({ netLevel: 'institute' }); document.querySelectorAll('#map .node')[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); await T.frame(); [...document.querySelectorAll('#map .segmented button')].find(b => b.textContent === 'Shipments').click()`,
  [r => (r.sel === "Shipments into Port Alder" ? "" : `selection after mode switch: ${r.sel}`), r => (r.tabs.shipments === 206 ? "" : `expected 206 shipments into Port Alder, got ${r.tabs.shipments}`)]);
await scenario("map: change level clears map selection", "[...document.querySelectorAll('#map .segmented button')].find(b => b.textContent === 'Countries').click()",
  [r => (r.sel === null ? "" : `selection not cleared: ${r.sel}`)]);
await scenario("map: click country flow, back to cities", `T.set({ mapMode: 'trips' }); await T.frame(); document.querySelector('#map .flow .hit').dispatchEvent(new MouseEvent('click', { bubbles: true })); await T.frame(); [...document.querySelectorAll('#map .segmented button')].find(b => b.textContent === 'Cities').click()`,
  [r => (r.sel === null ? "" : `country flow selection survived the switch to cities: ${r.sel}`)]);
await scenario("map: background click clears selection", `document.querySelectorAll('#map .node')[3].dispatchEvent(new MouseEvent('click', { bubbles: true })); await T.frame(); document.querySelector('#map .map-bg').dispatchEvent(new MouseEvent('click', { bubbles: true }))`,
  [r => (r.sel === null ? "" : `still selected: ${r.sel}`)]);
await scenario("network: select cell, timeline follows", `document.querySelectorAll('#network .mx-cells rect')[9].dispatchEvent(new MouseEvent('click', { bubbles: true }))`,
  [r => (r.tabs.messages === 288 ? "" : `evidence ${r.tabs.messages} != 288`), r => (r.timeline === 288 ? "" : `timeline ${r.timeline} != 288`)]);
await scenario("network: unit level clears institute selection", "[...document.querySelectorAll('#network .segmented button')].find(b => b.dataset.value === 'unit').click()",
  [r => (r.sel === null ? "" : `still selected: ${r.sel}`)]);
await scenario("network selection + map mode switch keeps it", "T.set({ netLevel: 'institute' }); await T.frame(); document.querySelectorAll('#network .mx-cells rect')[9].dispatchEvent(new MouseEvent('click', { bubbles: true })); await T.frame(); [...document.querySelectorAll('#map .segmented button')].find(b => b.textContent === 'Shipments').click()",
  [r => (r.sel?.startsWith("Messages") ? "" : `network selection lost: ${r.sel}`)]);
await scenario("tree: click name and project number", `T.reset(); await T.frame(); const n = [...document.querySelectorAll('#tree .tree-name')].find(e => e.textContent === 'Lantern College'); n.dispatchEvent(new MouseEvent('click', { bubbles: true })); await T.frame(); [...document.querySelectorAll('#tree .tree-name')].find(e => e.textContent === 'Lantern College').parentNode.querySelectorAll('.tree-num.clickable')[1].dispatchEvent(new MouseEvent('click', { bubbles: true }))`,
  ["consistent"]);
const treeState = await ev("({ org: T.state.org, project: T.state.project })");
console.log(`${treeState.org === "I11" && treeState.project === 1 ? "PASS" : "FAIL"}  tree clicks set org=I11, project=J02 (got ${JSON.stringify(treeState)})`);
if (!(treeState.org === "I11" && treeState.project === 1)) results.push(["tree clicks", ["wrong state"]]);
await scenario("tree: keyboard Enter on a name", `T.reset(); await T.frame(); const n = [...document.querySelectorAll('#tree .tree-name')].find(e => e.textContent === 'Meridian Lab'); n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`,
  ["consistent", r => (r.tabs.messages > 0 ? "" : "keyboard selection gave no messages")]);
await scenario("evidence: search with special characters", "T.reset(); T.set({ search: '(*[' })", [r => (r.tabs.messages === 0 ? "" : "expected no match")]);
await scenario("evidence: search, then clear", "T.set({ search: 'calibration' }); await T.frame(); T.set({ search: '' })");
await scenario("pinned A then reset", "T.set({ range: [0, 90] }); T.set({ pinned: [0, 90] }); T.set({ range: [90, 181] }); await T.frame(); T.reset()",
  [r => (r.range[0] === 0 && r.range[1] === 365 ? "" : "range not reset")]);
await scenario("departure / dispatch date anchors", "T.set({ tripDate: 'dep', shipDate: 'dis', range: [181, 365] })");
await scenario("spread map + events off + all flows", "T.set({ tripDate: 'arr', shipDate: 'rec', mapSpread: true, showEvents: false, topN: 600, mapMode: 'trips' })");

// ---- regressions for the code-review fixes
await scenario("Q1 table never shows NaN / Infinity (J03 in January)", "T.reset(); T.set({ compareTab: 'projects', range: [0, 31] })",
  ["consistent"]);
const q1text = await ev("document.querySelector('#compare').textContent");
const nanOk = !/NaN|Infinity/.test(q1text);
console.log(`${nanOk ? "PASS" : "FAIL"}  no NaN/Infinity in the Q1 table`);
if (!nanOk) results.push(["Q1 NaN", ["NaN or Infinity shown"]]);
const widths = await ev("T.reset(), [...document.querySelectorAll('#compare .cbar.msg')].map(b => b.getBoundingClientRect().width)");
await ev("T.frame()");
const widths2 = await ev("[...document.querySelectorAll('#compare .cbar.msg')].map(b => Math.round(b.getBoundingClientRect().width))");
const barsOk = new Set(widths2).size > 1 && Math.max(...widths2) <= 56;
console.log(`${barsOk ? "PASS" : "FAIL"}  Q1 bars are proportional (widths ${widths2.join(", ")})`);
if (!barsOk) results.push(["Q1 bars", [`widths ${widths2}`]]);
await scenario("clicking the active map level keeps the selection", `document.querySelectorAll('#map .node')[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); await T.frame(); [...document.querySelectorAll('#map .segmented button')].find(b => b.textContent === 'Cities').click()`,
  [r => (r.sel === "Trip legs into Port Alder" ? "" : `selection: ${r.sel}`)]);
const tlScope = await ev("document.querySelector('#timeline .scope').textContent");
const scopeOk = !/selection/.test(tlScope);
console.log(`${scopeOk ? "PASS" : "FAIL"}  timeline label ignores a map selection ("${tlScope}")`);
if (!scopeOk) results.push(["timeline scope", [tlScope]]);
await scenario("network selection kept, evidence tab kept on map mode switch", `T.reset(); T.set({ tab: 'messages' }); await T.frame(); document.querySelectorAll('#network .mx-cells rect')[9].dispatchEvent(new MouseEvent('click', { bubbles: true })); await T.frame(); [...document.querySelectorAll('#map .segmented button')].find(b => b.textContent === 'Shipments').click()`,
  [r => (r.sel?.startsWith("Messages") ? "" : `selection ${r.sel}`)]);
const tabNow = await ev("T.state.tab");
console.log(`${tabNow === "messages" ? "PASS" : "FAIL"}  evidence stays on the messages tab (got ${tabNow})`);
if (tabNow !== "messages") results.push(["evidence tab", [tabNow]]);
const paging = await ev(`(async () => { T.reset(); T.set({ tab: 'messages', mapMode: 'trips' }); await T.frame();
  [...document.querySelectorAll('#evidence .more-row button')][0].click(); await T.frame();
  const before = document.querySelectorAll('#evidence tbody tr').length;
  T.set({ topN: 20 }); await T.frame(); T.set({ snapshot: 100 }); await T.frame();
  return [before, document.querySelectorAll('#evidence tbody tr').length]; })()`);
const pagingOk = paging[0] === 400 && paging[1] === 400;
console.log(`${pagingOk ? "PASS" : "FAIL"}  evidence paging survives map slider / tree snapshot (${paging.join(" -> ")})`);
if (!pagingOk) results.push(["paging", [paging.join("->")]]);
const pendingSearch = await ev(`(async () => { T.reset(); await T.frame(); const s = document.querySelector('#evidence input[type=search]');
  s.value = 'calibration'; s.dispatchEvent(new Event('input')); T.reset(); await new Promise(r => setTimeout(r, 350));
  return [T.state.search, s.value]; })()`);
const pendingOk = pendingSearch[0] === "" && pendingSearch[1] === "";
console.log(`${pendingOk ? "PASS" : "FAIL"}  a search typed just before Reset is dropped (${JSON.stringify(pendingSearch)})`);
if (!pendingOk) results.push(["pending search", [JSON.stringify(pendingSearch)]]);
const typing = await ev(`(async () => { const s = document.querySelector('#evidence input[type=search]');
  s.value = 'cal'; s.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 260));
  s.value = 'calib'; s.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 260));
  const out = [T.state.search, s.value]; T.reset(); return out; })()`);
const typingOk = typing[0] === "calib" && typing[1] === "calib";
console.log(`${typingOk ? "PASS" : "FAIL"}  continued typing is not overwritten (${JSON.stringify(typing)})`);
if (!typingOk) results.push(["typing", [JSON.stringify(typing)]]);
const dates = await ev(`(async () => { T.reset(); T.set({ range: [0, 181] }); await T.frame();
  const [a, b] = document.querySelectorAll('.date-row input'); a.value = '2025-09-01'; a.dispatchEvent(new Event('change'));
  const r1 = [...T.state.range]; b.value = '2025-02-01'; b.dispatchEvent(new Event('change')); return [r1, [...T.state.range]]; })()`);
const datesOk = dates[0][0] === 243 && dates[0][1] === 244 && dates[1][0] === 31 && dates[1][1] === 32;
console.log(`${datesOk ? "PASS" : "FAIL"}  date inputs drag the other end along (${JSON.stringify(dates)})`);
if (!datesOk) results.push(["date inputs", [JSON.stringify(dates)]]);
const keys = await ev(`(async () => { T.reset(); T.set({ view: 'tree' }); await T.frame(); // only the visible tab can take keyboard focus
  const t = [...document.querySelectorAll('#tree .tree-name')].find(e => e.textContent === 'Estuary Consortium').parentNode.querySelector('.toggle');
  t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  await new Promise(r => setTimeout(r, 400)); // rows fade out over 150 ms before removal
  const collapsed = ![...document.querySelectorAll('#tree .tree-name')].some(e => e.textContent === 'Meridian Lab');
  const focusKept = document.activeElement?.classList?.contains('toggle');
  document.querySelectorAll('#map .node')[2].dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); await T.frame();
  return [collapsed, focusKept, T.state.selection?.label || null]; })()`);
const keysOk = keys[0] && keys[1] && keys[2] === "Trip legs into Greywick"; // map node #2 = L03 Greywick
console.log(`${keysOk ? "PASS" : "FAIL"}  Space opens/closes tree branches (focus kept) and selects map cities (${JSON.stringify(keys)})`);
if (!keysOk) results.push(["keyboard", [JSON.stringify(keys)]]);
await ev("T.reset()");

// timeline brush with real mouse events: drag across roughly February (scroll to the top first:
// earlier focus() calls may have scrolled the timeline out of view)
await ev("window.scrollTo(0, 0)");
await sleep(100);
const box = await ev(`(() => { const r = document.querySelector('#timeline .brush .overlay').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, sy: window.scrollY }; })()`);
await ev("T.reset()");
const yMid = box.y + box.h / 2;
const x1 = box.x + box.w * (31.5 / 365), x2 = box.x + box.w * (59.5 / 365);
await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: yMid, button: "left", clickCount: 1 });
for (let k = 1; k <= 5; k++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1 + (x2 - x1) * k / 5, y: yMid, button: "left", buttons: 1 });
await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: yMid, button: "left", clickCount: 1 });
await sleep(150);
await scenario("timeline: mouse brush over February snaps to days", "", ["consistent", r => (Math.abs(r.range[0] - 32) <= 1 && Math.abs(r.range[1] - 60) <= 1 ? "" : `range ${r.range}`)]);
await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x + box.w * 0.8, y: yMid, button: "left", clickCount: 1 });
await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x + box.w * 0.8, y: yMid, button: "left", clickCount: 1 });
await sleep(150);
await scenario("timeline: click outside brush resets to full year", "", [r => (r.range[0] === 0 && r.range[1] === 365 ? "" : `range ${r.range}`)]);

// resize and dark mode
await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(400);
await scenario("resize to 900 px", "");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
await sleep(400);
await scenario("switch to dark mode", "");
await scenario("timing test restores the view", "T.set({ org: 'I05', range: [10, 50] }); await T.frame(); const { runTiming } = await import('" + URL_ + "js/perf.js'); await runTiming(window.gce.db)");
const after = await ev("({ org: T.state.org, range: [...T.state.range] })");
const restored = after.org === "I05" && after.range[0] === 10 && after.range[1] === 50;
console.log(`${restored ? "PASS" : "FAIL"}  timing test restored org and dates (got ${JSON.stringify(after)})`);
if (!restored) results.push(["timing restore", ["not restored"]]);

const failed = results.filter(([, p]) => p.length).length;
console.log(`\n${failed ? failed + " scenario(s) FAILED" : `All ${results.length} scenarios passed`} · uncaught errors: ${errors.length}`);
ws.close();
proc.kill();
process.exit(failed ? 1 : 0);
