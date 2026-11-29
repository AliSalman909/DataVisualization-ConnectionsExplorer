/* Entry point: load the data, start the views, report load and update times. */
import { loadData } from "./data.js";
import { state } from "./state.js";
import { initFilters } from "./filters.js";
import { initTimeline } from "./timeline.js";
import { initEvidence } from "./evidence.js";
import { initMap } from "./map.js";
import { initNetwork } from "./network.js";
import { initTree } from "./tree.js";
import { initCompare } from "./compare.js";
import { initNav } from "./nav.js";
import { initTiming } from "./perf.js";
import { initThemeToggle } from "./theme.js";
import { el, fmtInt } from "./util.js";

const status = document.getElementById("data-status");
const loading = document.getElementById("loading");
const loadingMsg = document.getElementById("loading-msg");

function fail(title, detail) {
  loading.replaceChildren(el("div", { class: "loading-box error" },
    el("h2", { text: title }), el("p", { text: detail })));
  status.textContent = "Not loaded";
}

async function boot() {
  initThemeToggle(document.getElementById("theme-slot"));
  if (location.protocol === "file:") {
    fail("Open the platform through a local web server",
      "Browsers block reading data files from a page opened by double-click. In the platform folder run:  python -m http.server 8000  then open http://localhost:8000");
    return;
  }
  let db;
  try {
    db = await loadData("data/", (k, n, name) => { loadingMsg.textContent = `Loading ${k} of ${n}: ${name}`; });
  } catch (err) {
    fail("Could not load the data", `${err.message}. Run  python scripts/preprocess.py  from the project folder to create platform/data, then reload.`);
    return;
  }

  const t = performance.now();
  initFilters(db, document.getElementById("sidebar"));
  initTimeline(db, document.getElementById("timeline"));
  initMap(db, document.getElementById("map"));
  initNetwork(db, document.getElementById("network"));
  initTree(db, document.getElementById("tree"));
  initCompare(db, document.getElementById("compare"));
  initNav(db, document.getElementById("viewnav"));
  initEvidence(db, document.getElementById("evidence"));
  db.timing.firstRenderMs = performance.now() - t;
  db.timing.readyMs = performance.now(); // since navigation start
  loading.remove();

  const ok = db.integrity.problems.length === 0;
  const counts = `${fmtInt(db.nMsg)} messages · ${fmtInt(db.trips.length)} trips · ${fmtInt(db.shipments.length)} shipments · ${fmtInt(db.events.length)} events`;
  const ready = `ready in ${(db.timing.readyMs / 1000).toFixed(2)} s`;
  const lastUpdate = el("span", { class: "perf" });
  const timingBtn = el("button", { type: "button", class: "btn btn-small header-btn", text: "Timing test",
    title: "Run a fixed set of interactions and time each one until the screen has redrawn" });
  status.replaceChildren(
    el("span", { text: counts }),
    el("span", { class: ok ? "badge ok" : "badge warn", text: ok ? "✓ row counts match manifest" : "⚠ row counts differ from manifest",
      title: ok ? "Loaded rows equal the counts recorded by the preprocessing script" : db.integrity.problems.join("\n") }),
    el("span", { class: "perf", text: ready }), lastUpdate, timingBtn);
  initTiming(db, timingBtn);
  document.addEventListener("gce:update", e => {
    lastUpdate.textContent = `last update ${e.detail.ms.toFixed(0)} ms`;
  });

  console.info("[GCE] load timing (ms)", {
    fetch: Math.round(db.timing.fetchMs), parse: Math.round(db.timing.parseMs),
    firstRender: Math.round(db.timing.firstRenderMs), readySinceNavigation: Math.round(db.timing.readyMs),
  });
  if (!ok) console.warn("[GCE] integrity problems", db.integrity.problems);
  window.gce = { db, state }; // for checking numbers from the browser console
}

boot();
