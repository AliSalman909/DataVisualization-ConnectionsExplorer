// Measures load and interaction time of the platform in real (not virtual) time by
// driving headless Chrome through the DevTools protocol. It loads the page RUNS times,
// runs the built-in timing test (platform/js/perf.js) on each load and prints medians.
//
//   1. serve the platform:   cd platform && python -m http.server 8765
//   2. run:                  node --no-warnings analysis/measure_timing.mjs [chrome.exe path]
//
// The same timing test can be run by hand with the "Timing test" button in the header.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const URL_ = process.env.GCE_URL || "http://127.0.0.1:8765/";
const RUNS = 3, PORT = 9333;
const chrome = process.argv[2] || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const profile = mkdtempSync(path.join(tmpdir(), "gce-chrome-"));
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function json(p) {
  for (let i = 0; i < 50; i++) {
    try { return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json(); } catch { await sleep(200); }
  }
  throw new Error("Chrome DevTools endpoint did not start");
}

const version = await json("/json/version");
const page = (await json("/json/list")).find(t => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}) => new Promise(r => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const evaluate = async expr => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
};

await send("Page.enable");
await send("Runtime.enable");
await send("Network.enable");
await send("Network.setCacheDisabled", { cacheDisabled: true }); // every load fetches the data again

const loads = [], interactions = [];
for (let run = 0; run < RUNS; run++) {
  await send("Page.navigate", { url: URL_ });
  for (let i = 0; i < 150 && !(await evaluate("!!window.gce")); i++) await sleep(100);
  await sleep(300);
  loads.push(await evaluate("({...window.gce.db.timing})"));
  interactions.push(await evaluate(`import("${URL_}js/perf.js").then(m => m.runTiming(window.gce.db))`));
}
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const ms = v => `${Math.round(v)} ms`;

console.log(`Browser: ${version.Browser} (headless), ${RUNS} page loads, cache disabled\n`);
console.log("Load (median of runs):");
for (const [k, label] of [["fetchMs", "fetch data files"], ["parseMs", "parse + index"], ["firstRenderMs", "first render of all views"], ["readyMs", "page ready since navigation"]]) {
  console.log(`  ${label.padEnd(30)} ${ms(median(loads.map(l => l[k])))}   (runs: ${loads.map(l => Math.round(l[k])).join(", ")})`);
}
console.log("\nInteractions, click -> painted (median of runs):");
const names = interactions[0].map(r => r.name);
const per = names.map((n, i) => median(interactions.map(run => run[i].ms)));
names.forEach((n, i) => console.log(`  ${n.padEnd(48)} ${ms(per[i])}`));
console.log(`\n  median ${ms(median(per))}, slowest ${ms(Math.max(...per))}`);
ws.close();
proc.kill();
