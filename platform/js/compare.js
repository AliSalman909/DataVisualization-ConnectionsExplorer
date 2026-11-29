/* 4.7 Comparison panels: the "return to the comparison" views from the investigation plan.
   Q1 Projects: J01-J04 and a no-project baseline as rates per member per 30 days of
      active membership (message rate, share to fellow members vs baseline, trip rate),
      with the plan's sensitivity switches. With a pinned period A, each rate shows A too.
   Q2 Cities: every city's trip legs, equipment units and check-ins side by side (three
      separate measures, never added), plus Spearman rank agreement between them.
   Both follow the shared filters; clicking a row sets the project / selects the city. */
import { state, setState, subscribe } from "./state.js";
import { projectComparison, cityComparison, DATE_LABEL } from "./query.js";
import { el, fmtInt, rangeLabel, onActivate, howTo, TOPIC_LABELS } from "./util.js";

const pct = v => (Number.isFinite(v) ? `${(100 * v).toFixed(2)}%` : "—");
const rate = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : "—");

export function initCompare(db, card) {
  let exclBig = false, exclMulti = false, citySort = "legs";

  // the two investigation questions (docs/investigation-plan.md), shown above their comparison
  const QUESTIONS = {
    projects: {
      label: "Question 1 · Projects",
      text: "Do the four projects differ in how active their members are, and does sharing a project make people message each other more?",
      how: "Compared: projects J01–J04 against people on no project, as rates per member per 30 days of active membership "
        + "(messages sent, share sent to fellow members vs a chance baseline, trip legs).",
    },
    cities: {
      label: "Question 2 · Cities",
      text: "Do trips, shipments and events point to the same cities, and does that change between the first half (H1) and second half (H2) of 2025?",
      how: "Compared: every city's trip legs, equipment units and event check-ins side by side (never added together), "
        + "and how similarly the three measures rank the cities.",
    },
  };
  const tabs = el("div", { class: "tabs", role: "tablist" },
    Object.entries(QUESTIONS).map(([k, q]) => el("button", {
      type: "button", role: "tab", class: "tab", "data-key": k, text: q.label, onclick: () => setState({ compareTab: k }),
    })));
  const question = el("div", { class: "question-box" });
  const body = el("div", { class: "compare-body" });
  const tip = el("div", { class: "tooltip", hidden: true });
  card.append(
    el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Investigation questions" }),
        el("p", { class: "card-sub", text: "Our two questions, recomputed for the current dates and filters · pin period A on the timeline to compare two periods" }))),
    tabs, question, body);
  body.style.position = "relative";

  // ---------------- Q1
  function renderProjects() {
    const rows = projectComparison(db, state, { exclBig, exclMulti });
    const rowsA = state.pinned ? projectComparison(db, state, { exclBig, exclMulti, range: state.pinned }) : null;
    const max = k => d3.max(rows, r => (Number.isFinite(r[k]) ? r[k] : 0)) || 1;
    const mMax = max("m30"), tMax = max("t30");
    const check = (label, value, set) => {
      const box = el("input", { type: "checkbox" });
      box.checked = value;
      box.addEventListener("change", () => { set(box.checked); render(); });
      return el("label", { class: "check-field" }, box, el("span", { text: label }));
    };
    // fixed-width track with a proportional fill, so bar length = value / column maximum
    const bar = (v, m, cls) => el("span", { class: "ctrack" },
      el("span", { class: `cbar ${cls}`, style: `width:${Number.isFinite(v) ? Math.max(2, 100 * v / m) : 0}%` }));
    const cell = (v, d, m, cls, a) => el("td", { class: "num rate" },
      el("div", { class: "rate-line" }, bar(v, m, cls), el("strong", { text: rate(v, d) })),
      a !== undefined ? el("div", { class: "cell-sub", text: `A: ${rate(a, d)}` }) : null);
    const scope = [];
    if (state.topic >= 0) scope.push(`topic: ${TOPIC_LABELS[state.topic]}`);
    if (state.org) scope.push(`people in ${db.orgById.get(state.org).name}`);
    const table = el("table", { class: "data-table compare-table" },
      el("thead", {}, el("tr", {},
        ["Project", "Members", "Msgs / member / 30 d", "To fellow members (baseline)", "Trip legs / member / 30 d", "Travellers"]
          .map(h => el("th", { text: h })))),
      el("tbody", {}, rows.map((r, i) => {
        const a = rowsA?.[i];
        const ratio = r.fellowShare / r.baseline;
        const tr = el("tr", { class: "clickable", tabindex: 0 },
          el("th", {}, el("span", { class: "mono", text: r.key === "none" ? "—" : r.key }), ` ${r.label}`),
          el("td", { class: "num", text: fmtInt(r.members) }),
          cell(r.m30, 3, mMax, "msg", a?.m30),
          el("td", { class: "num" },
            el("strong", { text: pct(r.fellowShare) }),
            Number.isFinite(r.baseline) ? el("span", { class: "cell-sub", text: `vs ${pct(r.baseline)}${Number.isFinite(ratio) ? ` · ${ratio.toFixed(2)}×` : ""}` }) : null,
            a && Number.isFinite(a.fellowShare) ? el("span", { class: "cell-sub", text: `A: ${pct(a.fellowShare)} vs ${pct(a.baseline)}` }) : null),
          cell(r.t30, 4, tMax, "trip", a?.t30),
          el("td", { class: "num", text: fmtInt(r.travellers) }));
        const pick = () => setState({ project: state.project === r.project ? -1 : r.project, projectFellow: false });
        tr.addEventListener("click", pick);
        tr.addEventListener("keydown", onActivate(pick));
        if (state.project === r.project && r.project >= 0) tr.classList.add("on");
        return tr;
      })));
    body.replaceChildren(
      el("p", { class: "scope", text: `${rangeLabel(state.range)}${state.pinned ? ` (B) · A = ${rangeLabel(state.pinned)}` : ""}${scope.length ? " · " + scope.join(" · ") : ""} · trips dated by ${DATE_LABEL[state.tripDate]}` }),
      el("div", { class: "checks" },
        check("Exclude Meridian Lab and Dispatch Exchange staff (the two high-volume institutes)", exclBig, v => { exclBig = v; }),
        check("Exclude people on 2+ projects", exclMulti, v => { exclMulti = v; })),
      el("div", { class: "table-wrap compare-wrap" }, table),
      el("p", { class: "hint", text: "Click a row to filter every view to that project's members. A ratio near 1× = no more messaging between members than chance." }),
      howTo("q1",
        el("p", { class: "hint", text: "Rates = count ÷ days of active membership in the window × 30, so projects of different size and tenure compare fairly. 'No project' = people never listed on a project (service accounts excluded), over every day of the window." }),
        el("p", { class: "hint", text: "To fellow members = share of members' messages whose recipient is listed on the same project. Baseline = share of no-project people's messages that reach that project's members. A ratio near 1× means project members message each other no more than chance would give." }),
        el("p", { class: "hint", text: "The two checkboxes are the plan's sensitivity checks: does the result hold without the two high-volume institutes, or without people counted in two projects?" })));
  }

  // ---------------- Q2
  function renderCities() {
    const { rows, rho } = cityComparison(db, state);
    const rhoA = state.pinned ? cityComparison(db, { ...state, range: state.pinned }).rho : null;
    const keyOf = { legs: "legs", units: "units", checkins: "checkins" };
    rows.sort(citySort === "name" ? (p, q) => p.name.localeCompare(q.name) : (p, q) => q[keyOf[citySort]] - p[keyOf[citySort]] || p.name.localeCompare(q.name));
    const cols = [
      { k: "legs", title: `Trip legs (${DATE_LABEL[state.tripDate]})`, cls: "trips", unit: "trip legs" },
      { k: "units", title: `Equipment units (${DATE_LABEL[state.shipDate]})`, cls: "shipments", unit: "equipment units" },
      { k: "checkins", title: "Check-ins (event date)", cls: "checkins", unit: "check-ins" },
    ];
    for (const c of cols) c.total = d3.sum(rows, r => r[c.k]);

    const sortSel = el("select", { "aria-label": "Sort cities by", onchange: () => { citySort = sortSel.value; render(); } },
      [["legs", "Sort by trip legs"], ["units", "Sort by equipment units"], ["checkins", "Sort by check-ins"], ["name", "Sort by name"]]
        .map(([v, t]) => el("option", { value: v, text: t })));
    sortSel.value = citySort;
    const tierBtns = el("div", { class: "segmented", role: "radiogroup", "aria-label": "City type" },
      [["", "All cities"], ["hub", "Hubs"], ["secondary", "Secondary"]].map(([v, t]) => el("button", {
        type: "button", role: "radio", text: t, "aria-checked": String(state.tier === v), onclick: () => setState({ tier: v }),
      })));

    const wrap = el("div", { class: "city-chart" });
    const width = Math.max(420, body.clientWidth || 520);
    const nameW = 112, colGap = 10, colW = (width - nameW - colGap * 3) / 3, ROWH = 20, top = 34;
    const svg = d3.select(wrap).append("svg").attr("width", width).attr("height", top + rows.length * ROWH + 6)
      .attr("role", "img").attr("aria-label", "Cities compared on trip legs, equipment units and check-ins");
    cols.forEach((c, j) => {
      const x0 = nameW + colGap + j * (colW + colGap);
      c.x0 = x0;
      c.scale = d3.scaleLinear([0, d3.max(rows, r => r[c.k]) || 1], [0, colW - 44]);
      svg.append("text").attr("class", "cc-head").attr("x", x0).attr("y", 14).text(c.title);
      svg.append("text").attr("class", "cc-sub").attr("x", x0).attr("y", 27).text(`total ${fmtInt(c.total)}`);
    });
    const g = svg.selectAll("g.cc-row").data(rows, r => r.loc).join("g").attr("class", "cc-row")
      .attr("transform", (r, i) => `translate(0,${top + i * ROWH})`)
      .classed("on", r => state.selection?.map?.type === "city" && state.selection.map.level === "city" && state.selection.map.a === r.loc);
    g.append("rect").attr("class", "cc-bg").attr("width", width).attr("height", ROWH - 1).attr("rx", 3);
    g.append("text").attr("class", r => `cc-name ${r.tier}`).attr("x", 4).attr("y", 14).text(r => r.name);
    for (const c of cols) {
      g.append("rect").attr("class", `cc-bar ${c.cls}`).attr("x", c.x0).attr("y", 4).attr("height", ROWH - 9).attr("rx", 2)
        .attr("width", r => c.scale(r[c.k]));
      g.append("text").attr("class", "cc-val").attr("x", r => c.x0 + c.scale(r[c.k]) + 4).attr("y", 14).text(r => fmtInt(r[c.k]));
    }
    g.on("pointermove", (ev, r) => {
      tip.replaceChildren(el("div", { class: "tip-title", text: `${r.name} · ${r.tier} city · ${db.countries[r.country].name}` }),
        ...cols.map(c => el("div", { class: "tip-row" }, el("strong", { text: fmtInt(r[c.k]) }),
          el("span", { text: `${c.unit} (${c.total ? (100 * r[c.k] / c.total).toFixed(1) : 0}% of shown cities)` }))),
        el("div", { class: "tip-row" }, el("strong", { text: fmtInt(r.travellers) }), el("span", { text: "distinct travellers" })),
        el("div", { class: "tip-row" }, el("strong", { text: fmtInt(r.events) }), el("span", { text: "confirmed events" })),
        el("div", { class: "tip-row" }, el("span", { text: "click to select it on the map" })));
      tip.hidden = false;
      const [px, py] = d3.pointer(ev, body);
      const tw = tip.offsetWidth;
      tip.style.left = `${px + 14 + tw > body.clientWidth ? px - tw - 14 : px + 14}px`;
      tip.style.top = `${py + 14}px`;
    }).on("pointerleave", () => { tip.hidden = true; })
      .on("click", (ev, r) => {
        const mode = state.mapMode;
        setState({ mapLevel: "city", tab: mode, view: "map", selection: { // open the map with the city selected
          kind: mode, map: { type: "city", level: "city", a: r.loc, dir: "in" },
          label: `${mode === "trips" ? "Trip legs" : "Shipments"} into ${r.name}`, test: x => x.d === r.loc } });
      });

    const rhoText = (x, label) => `${label}legs ~ units ${rate(x.legsUnits, 2)} · legs ~ check-ins ${rate(x.legsCheckins, 2)} · units ~ check-ins ${rate(x.unitsCheckins, 2)}`;
    const secShare = !state.tier && !rows.every(r => r.tier === "hub")
      ? cols.map(c => `${c.unit} ${c.total ? (100 * d3.sum(rows.filter(r => r.tier === "secondary"), r => r[c.k]) / c.total).toFixed(1) : 0}%`).join(", ")
      : null;
    body.replaceChildren(...[
      el("p", { class: "scope", text: `${rangeLabel(state.range)}${state.pinned ? " (B)" : ""} · ${rows.length} cities${state.country >= 0 ? ` in ${db.countries[state.country].name}` : ""}` }),
      el("div", { class: "map-tools" }, el("div", { class: "tool" }, el("span", { text: "Cities" }), tierBtns),
        el("label", { class: "tool" }, el("span", { text: "Order" }), sortSel)),
      el("div", { class: "rho" },
        el("strong", { text: `Rank agreement across these ${rows.length} cities (Spearman ρ): ` }), rhoText(rho, ""),
        rhoA ? el("div", { class: "cell-sub", text: rhoText(rhoA, `A (${rangeLabel(state.pinned)}): `) }) : null,
        el("div", { class: "cell-sub", text: "1 = the measures rank cities the same way, 0 = unrelated, below 0 = opposite." })),
      secShare ? el("p", { class: "hint", text: `Share going to the 18 secondary cities: ${secShare}.` }) : null,
      wrap,
      el("p", { class: "hint", text: "Click a city to open it on the Map. Hub cities in bold." }),
      howTo("q2",
        el("p", { class: "hint", text: "Each column has its own scale and unit; the three measures are never added together. Check-ins exclude the drill event (E047)." }),
        el("p", { class: "hint", text: "Use Cities above (or City type in the sidebar) for the within-tier comparison, and pin period A on the timeline to compare two periods: the rank agreement is then shown for A as well." })),
      tip].filter(Boolean));
  }

  function render() {
    for (const b of tabs.children) b.setAttribute("aria-selected", b.dataset.key === state.compareTab);
    const q = QUESTIONS[state.compareTab] || QUESTIONS.projects;
    question.replaceChildren(
      el("span", { class: "question-label", text: q.label.split(" · ")[0] }),
      el("p", { class: "question-text", text: q.text }),
      el("p", { class: "hint", text: q.how }));
    (state.compareTab === "cities" ? renderCities : renderProjects)();
  }

  const WATCH = ["range", "pinned", "topic", "org", "project", "country", "tier", "tripDate", "shipDate", "selection", "compareTab", "mapMode"];
  subscribe(changed => { if (WATCH.some(k => changed.has(k))) render(); });
  render();
  let w = body.clientWidth;
  new ResizeObserver(() => { if (Math.abs(body.clientWidth - w) > 4) { w = body.clientWidth; render(); } }).observe(body);
}
