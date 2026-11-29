/* 4.5 Communication network as a direction-aware matrix.
   Rows = sender's group, columns = recipient's group, so A->B and B->A are separate
   cells. Institute level (12x12) or unit level (24x24), grouped by consortium.
   Colour = messages between different groups; the diagonal (messages inside one
   group, roughly 85% of all) is shown as numbers only so it does not swamp the scale.
   Clicking a cell selects that directed relationship: the evidence panel lists its
   messages, the timeline redraws for it, and the side panel shows its endpoints. */
import { state, setState, subscribe } from "./state.js";
import { messageMatrix, messagesInRange } from "./query.js";
import { el, fmtInt, rangeLabel, howTo, TOPIC_LABELS } from "./util.js";

// sequential blue ramp (palette steps 100 -> 700); dark mode runs from dark to light
const RAMP_LIGHT = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
const RAMP_DARK = ["#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];
import { isDark } from "./theme.js";
const fmtCell = v => (v >= 10000 ? d3.format(".3~s")(v) : fmtInt(v));

export function initNetwork(db, card) {
  const groupsOf = level => (level === "unit" ? db.units : db.institutes);
  const grpArr = level => (level === "unit" ? db.pUnit : db.pInst);
  const instOfUnit = u => db.orgById.get(u.parent_id);
  const labelOf = (level, g) => (level === "unit" ? `${instOfUnit(g).name} · ${g.name.replace(instOfUnit(g).name + " ", "")}` : g.name);
  const consOf = (level, g) => db.orgById.get(level === "unit" ? instOfUnit(g).parent_id : g.parent_id);
  const levelWord = level => (level === "unit" ? "unit" : "institute");

  function makeSelection(level, a, b) {
    const gs = groupsOf(level), grp = grpArr(level);
    return {
      kind: "messages", net: { level, a, b },
      label: `Messages ${labelOf(level, gs[a])} → ${labelOf(level, gs[b])}`,
      test: i => grp[db.mS[i]] === a && grp[db.mR[i]] === b,
    };
  }
  const select = (a, b) => setState({ selection: makeSelection(state.netLevel, a, b), tab: "messages" });
  const netSel = () => {
    const n = state.selection?.net;
    return n && n.level === state.netLevel ? n : null;
  };

  // ---------- layout
  const levelSeg = el("div", { class: "segmented", role: "radiogroup", "aria-label": "Network level" },
    [["institute", "Institutes (12)"], ["unit", "Units (24)"]].map(([v, t]) => el("button", {
      type: "button", role: "radio", "data-value": v, text: t,
      onclick: () => { if (v !== state.netLevel) setState({ netLevel: v, ...(state.selection?.net ? { selection: null } : {}) }); },
    })));
  const scope = el("p", { class: "scope" });
  const svgWrap = el("div", { class: "matrix-wrap" });
  const tip = el("div", { class: "tooltip", hidden: true });
  svgWrap.append(tip);
  const side = el("aside", { class: "map-info net-info", "aria-live": "polite" });
  const legend = el("div", { class: "map-legend" });
  card.append(
    el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Communication network" }),
        el("p", { class: "card-sub", text: "Directed message counts: row = sender's group, column = recipient's group · click a cell for its messages" })),
      el("div", { class: "card-tools" }, levelSeg)),
    scope,
    el("div", { class: "map-body" }, svgWrap, side),
    legend);
  const svg = d3.select(svgWrap).insert("svg", ":first-child").attr("role", "img")
    .attr("aria-label", "Matrix of messages between organizational groups");

  let mat = null, width = 0;
  const compute = () => { mat = messageMatrix(db, state, state.netLevel); };

  function render() {
    const level = state.netLevel, gs = groupsOf(level), { G, m } = mat, sel = netSel();
    width = svgWrap.clientWidth || 700;
    const consW = 20, labelW = level === "unit" ? 210 : 165, top = level === "unit" ? 186 : 132, rightW = 58, bottomH = 34;
    const cell = Math.max(12, Math.min(42, Math.floor((width - consW - labelW - rightW - 8) / G)));
    const x0 = consW + labelW, y0 = top, size = cell * G;
    svg.attr("width", width).attr("height", y0 + size + bottomH);
    svg.selectAll("*").remove();

    let max = 0, total = 0;
    const rowT = new Float64Array(G), colT = new Float64Array(G);
    for (let a = 0; a < G; a++) for (let b = 0; b < G; b++) {
      const v = m[a * G + b];
      total += v; rowT[a] += v; colT[b] += v;
      if (a !== b && v > max) max = v;
    }
    const color = d3.scaleSequential(d3.interpolateRgbBasis(isDark() ? RAMP_DARK : RAMP_LIGHT)).domain([0, max || 1]);
    const ink = c => (d3.lab(c).l > 62 ? "#191919" : "#ffffff");

    svg.append("rect").attr("class", "map-bg").attr("width", width).attr("height", y0 + size + bottomH)
      .on("click", () => { if (state.selection?.net) setState({ selection: null }); });

    // axis titles
    svg.append("text").attr("class", "mx-title").attr("x", x0 - 8).attr("y", y0 - 8).attr("text-anchor", "end").text("From (sender) ↓");
    svg.append("text").attr("class", "mx-title").attr("x", x0 + size + 6).attr("y", y0 - 8).text("Sent");
    svg.append("text").attr("class", "mx-title").attr("x", x0).attr("y", 14).text("To (recipient) →");

    // consortium blocks: separators, side labels
    const runs = [];
    gs.forEach((g, i) => {
      const c = consOf(level, g);
      if (!runs.length || runs[runs.length - 1].c !== c) runs.push({ c, start: i, end: i + 1 });
      else runs[runs.length - 1].end = i + 1;
    });
    const blocks = svg.append("g").attr("class", "mx-blocks");
    for (const r of runs) {
      const ya = y0 + r.start * cell, yb = y0 + r.end * cell;
      blocks.append("line").attr("class", "mx-cons-bar").attr("x1", 8).attr("x2", 8).attr("y1", ya + 2).attr("y2", yb - 2);
      blocks.append("text").attr("class", "mx-cons").attr("transform", `translate(${15},${(ya + yb) / 2}) rotate(-90)`)
        .attr("text-anchor", "middle").text(r.c.name.replace(" Consortium", ""));
    }

    // cells
    const cells = [];
    for (let a = 0; a < G; a++) for (let b = 0; b < G; b++) cells.push({ a, b, v: m[a * G + b] });
    const cg = svg.append("g").attr("class", "mx-cells");
    const rects = cg.selectAll("rect").data(cells).join("rect")
      .attr("x", d => x0 + d.b * cell).attr("y", d => y0 + d.a * cell)
      .attr("width", cell - 1.5).attr("height", cell - 1.5).attr("rx", 2)
      .attr("class", d => (d.a === d.b ? "diag" : d.v ? "" : "zero"))
      .style("fill", d => (d.a !== d.b && d.v ? color(d.v) : null));
    if (cell >= 30) {
      cg.selectAll("text").data(cells.filter(d => d.v)).join("text")
        .attr("x", d => x0 + d.b * cell + (cell - 1.5) / 2).attr("y", d => y0 + d.a * cell + cell / 2 + 3.5)
        .attr("class", d => (d.a === d.b ? "diag-num" : "cell-num"))
        .style("fill", d => (d.a === d.b ? null : ink(color(d.v))))
        .text(d => fmtCell(d.v));
    }
    // consortium separators over the cells
    for (const r of runs.slice(1)) {
      const p = r.start * cell - 0.75;
      blocks.append("line").attr("class", "mx-sep").attr("x1", x0 + p).attr("x2", x0 + p).attr("y1", y0).attr("y2", y0 + size);
      blocks.append("line").attr("class", "mx-sep").attr("x1", x0).attr("x2", x0 + size).attr("y1", y0 + p).attr("y2", y0 + p);
    }
    svg.node().append(blocks.node()); // keep separators above cells

    // labels and margin totals
    const rowLab = svg.append("g").selectAll("text").data(gs).join("text").attr("class", "mx-label")
      .attr("x", x0 - 6).attr("y", (g, i) => y0 + i * cell + cell / 2 + 4).attr("text-anchor", "end").text(g => labelOf(level, g));
    const angle = level === "unit" ? -68 : -50;
    const colLab = svg.append("g").selectAll("text").data(gs).join("text").attr("class", "mx-label")
      .attr("transform", (g, i) => `translate(${x0 + i * cell + cell / 2 + 3},${y0 - 6}) rotate(${angle})`).text(g => labelOf(level, g));
    svg.append("g").selectAll("text").data(gs).join("text").attr("class", "mx-total")
      .attr("x", x0 + size + 6).attr("y", (g, i) => y0 + i * cell + cell / 2 + 4).text((g, i) => fmtCell(rowT[i]));
    if (cell >= 30) {
      svg.append("text").attr("class", "mx-title").attr("x", x0 - 8).attr("y", y0 + size + 16).attr("text-anchor", "end").text("Received");
      svg.append("g").selectAll("text").data(gs).join("text").attr("class", "mx-total").attr("text-anchor", "middle")
        .attr("x", (g, i) => x0 + i * cell + cell / 2).attr("y", y0 + size + 16).text((g, i) => fmtCell(colT[i]));
    }
    const mark = (a, b) => {
      rowLab.classed("hl", (g, i) => i === a);
      colLab.classed("hl", (g, i) => i === b);
    };

    // selected cell outline + hover
    if (sel) {
      svg.append("rect").attr("class", "mx-selected").attr("x", x0 + sel.b * cell - 1).attr("y", y0 + sel.a * cell - 1)
        .attr("width", cell + 0.5).attr("height", cell + 0.5).attr("rx", 3);
      mark(sel.a, sel.b);
    }
    rects.on("pointermove", (ev, d) => {
      mark(d.a, d.b);
      const back = m[d.b * G + d.a];
      showTip(ev, d.a === d.b
        ? [`Inside ${labelOf(level, gs[d.a])}`, [fmtInt(d.v), "messages within this " + levelWord(level)], ["", "click to list them"]]
        : [`${labelOf(level, gs[d.a])} → ${labelOf(level, gs[d.b])}`, [fmtInt(d.v), "messages"],
          [fmtInt(back), "in the opposite direction"], ["", "click to list them"]]);
    }).on("pointerleave", () => {
      hideTip();
      if (sel) mark(sel.a, sel.b); else mark(-1, -1);
    }).on("click", (ev, d) => select(d.a, d.b));

    renderLegend(max, total, m, G);
  }

  function showTip(ev, [title, ...lines]) {
    tip.replaceChildren(el("div", { class: "tip-title", text: title }),
      ...lines.map(([v, label]) => el("div", { class: "tip-row" }, v ? el("strong", { text: v }) : null, el("span", { text: label }))));
    tip.hidden = false;
    const [px, py] = d3.pointer(ev, svgWrap);
    const tw = tip.offsetWidth;
    tip.style.left = `${px + 14 + tw > width ? px - tw - 14 : px + 14}px`;
    tip.style.top = `${py + 12}px`;
  }
  function hideTip() { tip.hidden = true; }

  function renderLegend(max, total, m, G) {
    let diag = 0;
    for (let a = 0; a < G; a++) diag += m[a * G + a];
    const ramp = isDark() ? RAMP_DARK : RAMP_LIGHT;
    legend.replaceChildren(
      el("p", {}, el("strong", { text: "Colour = messages between different groups" }), ` (0 – ${fmtInt(max)}) `,
        el("span", { class: "ramp", style: `background: linear-gradient(90deg, ${ramp.join(",")})` }),
        el("span", { class: "diag-key" }), " diagonal = messages inside one group (numbers only)"),
      howTo("network",
        el("p", { class: "hint", text: `Each direction has its own cell: row = sender's ${levelWord(state.netLevel)}, column = recipient's. `
          + `"Sent" and "Received" totals include the diagonal. Messages are counted once each, by send time (UTC), ${rangeLabel(state.range)}. `
          + `Service accounts are counted with their unit; use the Account type filter to separate them.` }),
        el("p", { class: "hint", text: total ? `${fmtInt(diag)} of ${fmtInt(total)} messages (${(100 * diag / total).toFixed(1)}%) stay inside one ${levelWord(state.netLevel)}.` : "" })));
  }

  function renderSide() {
    const level = state.netLevel, gs = groupsOf(level), { G, m } = mat, sel = netSel();
    const kv = (label, value) => el("div", { class: "kv" }, el("span", { text: label }), el("strong", { text: value }));
    const clear = el("button", { type: "button", class: "btn btn-small", text: "Clear selection", onclick: () => setState({ selection: null }) });
    const out = [];
    let total = 0, diag = 0;
    for (let a = 0; a < G; a++) for (let b = 0; b < G; b++) { total += m[a * G + b]; if (a === b) diag += m[a * G + b]; }
    if (!total) {
      out.push(el("p", { class: "empty-title", text: "No messages match the current filters." }));
    } else if (sel) {
      const rows = messagesInRange(db, state); // includes the selection and every filter
      const count = (key) => d3.rollups(rows, v => v.length, key).sort((p, q) => q[1] - p[1]);
      const senders = count(i => db.mS[i]), recipients = count(i => db.mR[i]);
      const topics = count(i => db.mTopic[i]);
      const person = ([p, n]) => el("div", { class: "kv" },
        el("span", {}, el("span", { class: "mono", text: db.pId[p] }), ` ${db.pSvc[p] ? "service account" : db.units[db.pUnit[p]].name}`),
        el("strong", { text: fmtInt(n) }));
      out.push(
        el("h3", { text: sel.a === sel.b ? `Inside ${labelOf(level, gs[sel.a])}` : `${labelOf(level, gs[sel.a])} → ${labelOf(level, gs[sel.b])}` }),
        kv("Messages", fmtInt(rows.length)),
        sel.a !== sel.b ? kv("Opposite direction", fmtInt(m[sel.b * G + sel.a])) : null,
        kv("Distinct senders", fmtInt(senders.length)), kv("Distinct recipients", fmtInt(recipients.length)),
        el("p", { class: "side-sub", text: "Top senders" }), ...senders.slice(0, 5).map(person),
        el("p", { class: "side-sub", text: "Top recipients" }), ...recipients.slice(0, 5).map(person),
        el("p", { class: "side-sub", text: "Topics" }), ...topics.map(([t, n]) => kv(TOPIC_LABELS[t], fmtInt(n))),
        el("p", { class: "hint", text: `Sent ${rangeLabel(state.range)}. All rows are in the evidence panel.` }), clear);
    } else {
      const links = [];
      for (let a = 0; a < G; a++) for (let b = 0; b < G; b++) if (a !== b && m[a * G + b]) links.push([a, b, m[a * G + b]]);
      links.sort((p, q) => q[2] - p[2]);
      out.push(el("h3", { text: "Messages in view" }),
        kv("Total", fmtInt(total)),
        kv(`Inside one ${levelWord(level)}`, `${fmtInt(diag)} (${(100 * diag / total).toFixed(1)}%)`),
        kv(`Between ${levelWord(level)}s`, `${fmtInt(total - diag)} (${(100 * (total - diag) / total).toFixed(1)}%)`),
        el("p", { class: "side-sub", text: `Largest links between ${levelWord(level)}s` }),
        ...links.slice(0, 6).map(([a, b, v]) => el("button", { type: "button", class: "link-btn", onclick: () => select(a, b) },
          el("span", { text: `${labelOf(level, gs[a])} → ${labelOf(level, gs[b])}` }), el("strong", { text: fmtInt(v) }))),
        el("p", { class: "hint", text: `Sent ${rangeLabel(state.range)}. Click a cell or a link above to list its messages and endpoints.` }));
    }
    side.replaceChildren(...out.filter(Boolean));
  }

  function renderScope() {
    const parts = [];
    if (state.account !== "all") parts.push(state.account === "human" ? "people only" : "service accounts only");
    if (state.topic >= 0) parts.push(`topic: ${TOPIC_LABELS[state.topic]}`);
    if (state.org) parts.push(`messages with an end in ${db.orgById.get(state.org).name}`);
    if (state.project >= 0) parts.push(`sent by ${db.projects[state.project].name} members while active${state.projectFellow ? ", to fellow members" : ""}`);
    scope.textContent = `Showing: ${parts.length ? parts.join(" · ") : "all messages"} · ${rangeLabel(state.range)}`;
    for (const b of levelSeg.children) b.setAttribute("aria-checked", b.dataset.value === state.netLevel);
  }

  const RECOMPUTE = ["range", "account", "topic", "org", "project", "projectFellow", "netLevel"];
  subscribe(changed => {
    const recompute = RECOMPUTE.some(k => changed.has(k));
    if (recompute) compute();
    if (recompute || changed.has("selection")) {
      render();
      renderSide();
      renderScope();
    }
  });
  document.addEventListener("gce:theme", () => render()); // light/dark switch changes the colour ramp
  compute();
  render();
  renderSide();
  renderScope();
  new ResizeObserver(() => { if (Math.abs(svgWrap.clientWidth - width) > 4) render(); }).observe(svgWrap);
}
