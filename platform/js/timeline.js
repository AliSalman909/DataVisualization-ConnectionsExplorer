/* 4.2 Timeline: messages per day over the whole year, people and service accounts
   in separate panels (each with its own y-scale: about 560 vs 16 messages a day,
   so one shared axis would flatten the service line). Brushing sets the shared
   date range; "Pin as A" keeps a period for side-by-side comparison with rates. */
import { state, setState, subscribe } from "./state.js";
import { dailyMessageCounts, describeFilters } from "./query.js";
import {
  el, dayToDate, dateToDay, clamp, NDAYS, fmtInt, fmtRate, fmtChange, fmtWeekday, rangeLabel,
} from "./util.js";

const PANELS = [
  { key: "human", name: "People", cls: "s1", h: 140 },
  { key: "service", name: "Service accounts", cls: "s2", h: 80 },
];
const M = { top: 4, right: 16, bottom: 24, left: 48 };
const LABEL_H = 20, GAP = 12;

function rolling7(arr) {
  const out = new Float64Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(arr.length - 1, i + 3); j++) { sum += arr[j]; n++; }
    out[i] = sum / n;
  }
  return out;
}

function sum(arr, [a, b]) {
  let s = 0;
  for (let i = a; i < b; i++) s += arr[i];
  return s;
}

export function initTimeline(db, card) {
  const smoothBtn = el("button", {
    type: "button", class: "btn btn-small", onclick: () => setState({ smooth: !state.smooth }),
  });
  const pinBtn = el("button", {
    type: "button", class: "btn btn-small",
    onclick: () => setState({ pinned: state.pinned ? null : [...state.range] }),
  });
  const scope = el("p", { class: "scope" });
  const wrap = el("div", { class: "chart-wrap" });
  const tip = el("div", { class: "tooltip", hidden: true });
  const stats = el("div", { class: "stats" });
  wrap.append(tip);
  card.append(
    el("div", { class: "card-head" },
      el("div", {},
        el("h2", { text: "Message activity" }),
        el("p", { class: "card-sub", text: "Messages per day · date field: send time (UTC) · drag across the chart to select dates" })),
      el("div", { class: "card-tools" }, smoothBtn, pinBtn)),
    scope, wrap, stats);

  const svg = d3.select(wrap).insert("svg", ":first-child").attr("role", "img")
    .attr("aria-label", "Messages per day in 2025, people and service accounts");
  let counts, x, brush, brushG, width = 0, lastSelWasMessages = false;

  function compute() {
    counts = dailyMessageCounts(db, state);
  }

  function render() {
    width = wrap.clientWidth || 800;
    let y = M.top;
    const panels = PANELS.map(p => {
      const panel = { ...p, labelY: y + 13, top: y + LABEL_H };
      panel.bottom = panel.top + p.h;
      panel.hidden = (p.key === "human" && state.account === "service") || (p.key === "service" && state.account === "human");
      y = panel.bottom + GAP;
      return panel;
    });
    const plotTop = panels[0].top, plotBottom = panels[1].bottom;
    svg.attr("width", width).attr("height", plotBottom + M.bottom);
    svg.selectAll("*").remove();
    x = d3.scaleUtc([dayToDate(0), dayToDate(NDAYS)], [M.left, width - M.right]);
    const xMid = i => x(dayToDate(i + 0.5));

    // comparison period A sits under the data
    if (state.pinned) {
      const [a, b] = state.pinned;
      const g = svg.append("g").attr("class", "pin-band");
      g.append("rect").attr("x", x(dayToDate(a))).attr("y", plotTop)
        .attr("width", Math.max(1, x(dayToDate(b)) - x(dayToDate(a)))).attr("height", plotBottom - plotTop);
      g.append("text").attr("x", x(dayToDate(a)) + 4).attr("y", plotTop + 12).text("A");
    }

    for (const p of panels) {
      const g = svg.append("g").attr("class", `panel ${p.cls}`);
      g.append("line").attr("class", "key").attr("x1", M.left).attr("x2", M.left + 14)
        .attr("y1", p.labelY - 4).attr("y2", p.labelY - 4);
      g.append("text").attr("class", "panel-label").attr("x", M.left + 20).attr("y", p.labelY).text(p.name);
      p.vals = state.smooth ? rolling7(counts[p.key]) : counts[p.key];
      const max = d3.max(p.vals);
      p.y = d3.scaleLinear([0, Math.max(max, 4)], [p.bottom, p.top]).nice(3);
      const ticks = p.y.ticks(3).filter(Number.isInteger);
      g.append("g").attr("class", "grid").selectAll("line").data(ticks.filter(t => t > 0)).join("line")
        .attr("x1", M.left).attr("x2", width - M.right).attr("y1", p.y).attr("y2", p.y);
      g.append("line").attr("class", "baseline").attr("x1", M.left).attr("x2", width - M.right)
        .attr("y1", p.bottom).attr("y2", p.bottom);
      g.append("g").attr("class", "axis").attr("transform", `translate(${M.left},0)`)
        .call(d3.axisLeft(p.y).tickValues(ticks).tickSize(0).tickPadding(6).tickFormat(d3.format(",~d")))
        .call(a => a.select(".domain").remove());
      if (p.hidden || max === 0) {
        g.append("text").attr("class", "empty-note").attr("x", (M.left + width - M.right) / 2)
          .attr("y", (p.top + p.bottom) / 2)
          .text(p.hidden ? "Hidden by the Account type filter" : `No messages from ${p.name.toLowerCase()} match the current filters`);
        p.hidden = true; // no crosshair dot for an empty panel
        continue;
      }
      g.append("path").attr("class", "series")
        .attr("d", d3.line().x((d, i) => xMid(i)).y(d => p.y(d))(p.vals));
    }

    const narrow = width < 640;
    svg.append("g").attr("class", "axis x").attr("transform", `translate(0,${plotBottom})`)
      .call(d3.axisBottom(x).ticks(d3.utcMonth.every(narrow ? 2 : 1)).tickFormat(d3.utcFormat("%b")).tickSizeOuter(0))
      .call(a => a.select(".domain").remove());

    // brush across both panels: dragging selects whole UTC days
    brush = d3.brushX().extent([[M.left, plotTop], [width - M.right, plotBottom]]).on("end", brushed);
    brushG = svg.append("g").attr("class", "brush").call(brush);

    // crosshair + tooltip (snaps to the nearest day; values for every visible series)
    const cross = svg.append("g").attr("class", "crosshair").style("display", "none");
    cross.append("line").attr("y1", plotTop).attr("y2", plotBottom);
    const dots = panels.filter(p => !p.hidden).map(p => ({ p, c: cross.append("circle").attr("class", p.cls).attr("r", 4) }));
    brushG.on("pointermove.tip", ev => {
      const [px] = d3.pointer(ev, svg.node());
      const d = clamp(Math.floor((x.invert(px) - dayToDate(0)) / 864e5), 0, NDAYS - 1);
      cross.style("display", null).attr("transform", `translate(${xMid(d)},0)`);
      for (const { p, c } of dots) c.attr("cy", p.y(p.vals[d]));
      tip.replaceChildren(
        el("div", { class: "tip-title", text: fmtWeekday(d) + (state.smooth ? " · 7-day average" : "") }),
        ...panels.filter(p => !p.hidden).map(p => el("div", { class: "tip-row" },
          el("span", { class: `tip-key ${p.cls}` }),
          el("strong", { text: fmtRate(p.vals[d]) }),
          el("span", { text: `${p.name} msgs/day` }))));
      tip.hidden = false;
      const left = xMid(d) + 14, tw = tip.offsetWidth;
      tip.style.left = `${left + tw > width ? xMid(d) - tw - 14 : left}px`;
      tip.style.top = `${plotTop}px`;
    }).on("pointerleave.tip", () => {
      cross.style("display", "none");
      tip.hidden = true;
    });
    moveBrush();
  }

  function brushed(ev) {
    if (!ev.sourceEvent) return; // programmatic move
    if (!ev.selection) {
      setState({ range: [0, NDAYS] });
      return;
    }
    const d0 = clamp(dateToDay(x.invert(ev.selection[0])), 0, NDAYS - 1);
    const d1 = clamp(dateToDay(x.invert(ev.selection[1])), d0 + 1, NDAYS);
    setState({ range: [d0, d1] });
    moveBrush(); // snap to whole days even if the range did not change
  }

  function moveBrush() {
    if (!brushG) return;
    const [a, b] = state.range;
    brushG.call(brush.move, a === 0 && b === NDAYS ? null : [x(dayToDate(a)), x(dayToDate(b))]);
  }

  function renderStats() {
    const row = (label, r) => {
      const days = r[1] - r[0], h = sum(counts.human, r), s = sum(counts.service, r);
      return { label, r, days, h, s, hr: h / days, sr: s / days, ar: (h + s) / days };
    };
    const rows = [];
    if (state.pinned) rows.push(row("A (pinned)", state.pinned));
    rows.push(row(state.pinned ? "B (selected)" : "Selected", state.range));
    const showH = state.account !== "service", showS = state.account !== "human";
    const head = ["Period", "Dates", "Days",
      ...(showH ? ["People msgs", "per day"] : []), ...(showS ? ["Service msgs", "per day"] : []), "All per day"];
    const table = el("table", { class: "stats-table" },
      el("thead", {}, el("tr", {}, head.map(h => el("th", { text: h })))),
      el("tbody", {}, rows.map(r => el("tr", {},
        el("th", { text: r.label }), el("td", { text: rangeLabel(r.r) }), el("td", { class: "num", text: r.days }),
        ...(showH ? [el("td", { class: "num", text: fmtInt(r.h) }), el("td", { class: "num", text: fmtRate(r.hr) })] : []),
        ...(showS ? [el("td", { class: "num", text: fmtInt(r.s) }), el("td", { class: "num", text: fmtRate(r.sr) })] : []),
        el("td", { class: "num", text: fmtRate(r.ar) }))),
      rows.length === 2 ? el("tr", { class: "change" },
        el("th", { text: "B vs A" }), el("td", { text: "change in rate per day" }), el("td"),
        ...(showH ? [el("td"), el("td", { class: "num", text: pct(rows[1].hr, rows[0].hr) })] : []),
        ...(showS ? [el("td"), el("td", { class: "num", text: pct(rows[1].sr, rows[0].sr) })] : []),
        el("td", { class: "num", text: pct(rows[1].ar, rows[0].ar) })) : null));
    stats.replaceChildren(table, el("p", { class: "hint", text: state.pinned
      ? "Same filters for both periods; periods of different length are compared as messages per day."
      : "Pin the current dates as period A, then select period B to compare at the same filters." }));
  }
  const pct = (b, a) => (a > 0 ? fmtChange(b / a - 1) : "—");

  function renderLabels() {
    smoothBtn.textContent = state.smooth ? "Show daily values" : "Show 7-day average";
    pinBtn.textContent = state.pinned ? "Clear period A" : "Pin dates as period A";
    // the timeline counts messages, so only a message selection (network cell) applies to it
    const f = describeFilters(db, state, { includeDates: false, includePlaces: false, selectionKinds: ["messages"] });
    scope.textContent = `Showing: ${f.length ? f.join(" · ") : "all messages, all accounts, all topics, all organizations"}`;
  }

  subscribe(changed => {
    const recount = ["account", "topic", "org", "project", "projectFellow"].some(k => changed.has(k))
      || (changed.has("selection") && (state.selection?.kind === "messages" || lastSelWasMessages));
    lastSelWasMessages = state.selection?.kind === "messages";
    if (recount) compute();
    if (recount || changed.has("smooth") || changed.has("pinned")) render();
    else if (changed.has("range")) moveBrush();
    if (recount || changed.has("range") || changed.has("pinned")) renderStats();
    renderLabels();
  });

  compute();
  render();
  renderStats();
  renderLabels();
  new ResizeObserver(() => {
    if (Math.abs(wrap.clientWidth - width) > 4) render();
  }).observe(wrap);
}
