// Captures the figures used in docs/findings.md by putting the running platform into each
// finding's exact state (same filters/selections a reader would set by hand) and
// screenshotting the relevant view.
//
//   1. cd platform && python -m http.server 8765
//   2. node --no-warnings analysis/capture_figures.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const URL_ = process.env.GCE_URL || "http://127.0.0.1:8765/";
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", "figures");
mkdirSync(OUT, { recursive: true });
const PORT = 9336;
const proc = spawn(process.argv[2] || "C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), "gce-fig-"))}`,
  "--no-first-run", "--window-size=1440,1000", "--blink-settings=preferredColorScheme=1", "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const json = async p => { for (let i = 0; i < 50; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(200); } } };
const ws = new WebSocket((await json("/json/list")).find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async x => {
  const r = await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result?.result?.value;
};
await send("Page.enable");
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
await send("Page.navigate", { url: URL_ });
for (let i = 0; i < 150 && !(await ev("!!window.gce")); i++) await sleep(100);
await ev(`(async () => { window.S = await import("${URL_}js/state.js"); })()`);

async function shot(name, setup, selector) {
  // views share one slot below the timeline: show the one being captured
  const view = { "#compare": "compare", "#map": "map", "#network": "network", "#tree": "tree" }[selector] || "map";
  await ev(`(async () => { S.resetState(); S.setState({ view: "${view}", mapMode: "trips", mapLevel: "city", mapSpread: false, tab: "messages", compareTab: "projects", netLevel: "institute", topN: 40, showEvents: true }); ${setup};
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); })()`);
  await sleep(500); // let transitions finish
  const box = await ev(`(() => { const r = document.querySelector("${selector}").getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; })()`);
  const img = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
    clip: { x: box.x - 4, y: box.y - 4, width: box.w + 8, height: box.h + 8, scale: 1 } });
  writeFileSync(path.join(OUT, name), Buffer.from(img.result.data, "base64"));
  console.log("wrote docs/figures/" + name);
}

const db = "window.gce.db";
// Finding 1
await shot("f1-projects-h1-vs-h2.png", "S.setState({ range: [0, 181] }); S.setState({ pinned: [0, 181] }); S.setState({ range: [181, 365], compareTab: 'projects' })", "#compare");
await shot("f1-j02-trips-sep-nov.png", `S.setState({ range: [243, 334], project: ${db}.projIndex.get("J02") })`, "#map");
await shot("f1-j04-fellow-network.png", `S.setState({ project: ${db}.projIndex.get("J04"), projectFellow: true })`, "#network");
// Finding 2
await shot("f2-cities-all.png", "S.setState({ compareTab: 'cities' })", "#compare");
await shot("f2-cities-secondary-h1-vs-h2.png", "S.setState({ range: [0, 181] }); S.setState({ pinned: [0, 181] }); S.setState({ range: [181, 365], compareTab: 'cities', tier: 'secondary' })", "#compare");
await shot("f2-port-alder-trips.png", `const a = ${db}.locIndex.get("L01"); S.setState({ tab: "trips", selection: { kind: "trips", map: { type: "city", level: "city", a, dir: "in" }, label: "Trip legs into Port Alder", test: t => t.d === a } })`, "#map");
await shot("f2-wrenford-port-alder-evidence.png", `const a = ${db}.locIndex.get("L02"), b = ${db}.locIndex.get("L01"); S.setState({ tab: "trips", selection: { kind: "trips", map: { type: "flow", level: "city", a, b }, label: "Trip legs Wrenford → Port Alder", test: t => t.o === a && t.d === b } })`, "#evidence");
ws.close();
proc.kill();
