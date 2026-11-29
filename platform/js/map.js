/* 4.4 Geographical flow map.
   Lines run from logged origin to destination at the fictional city coordinates;
   the arrowhead marks the destination and A->B and B->A curve to opposite sides.
   Trips and shipments are separate modes with their own units and date fields,
   never one combined weight. Only the largest flows are drawn (rule stated under
   the map); every row stays reachable in the evidence panel. */
import { state, setState, subscribe } from "./state.js";
import { flowRows, aggregateFlows, flowMeasure, eventsFiltered, personTest, DATE_LABEL } from "./query.js";
import { el, fmtInt, rangeLabel, onActivate, howTo } from "./util.js";

const MEASURES = {
  trips: [["legs", "Trip legs"], ["travellers", "Distinct travellers"]],
  shipments: [["units", "Equipment units"], ["consignments", "Consignments"]],
};
const SPREAD = 2; // schematic spread factor within a country
const ANCHORS = {
  trips: [["arr", "Arrival date"], ["dep", "Departure date"]],
  shipments: [["rec", "Receipt date"], ["dis", "Dispatch date"]],
};

function segmented(options, onPick, label) {
  const box = el("div", { class: "segmented", role: "radiogroup", "aria-label": label });
  for (const [value, text] of options) {
    box.append(el("button", { type: "button", role: "radio", "data-value": value, text, onclick: () => onPick(value) }));
  }
  box.sync = v => { for (const b of box.children) b.setAttribute("aria-checked", b.dataset.value === v); };
  return box;
}

export function initMap(db, card) {
  const nCountries = db.countries.length;
  const countryOf = i => db.locations[i].country;
  const nameAt = (level, i) => (level === "country" ? db.countries[i].name : db.locations[i].name);

  // ---------- selection built from a map click; rebuilt when the mode switches
  function makeSelection(m, mode = state.mapMode) {
    const key = m.level === "country" ? countryOf : i => i;
    const what = mode === "trips" ? "Trip legs" : "Shipments";
    if (m.type === "flow") {
      return { kind: mode, map: m, label: `${what} ${nameAt(m.level, m.a)} → ${nameAt(m.level, m.b)}`,
        test: r => key(r.o) === m.a && key(r.d) === m.b };
    }
    const into = m.dir !== "out";
    return { kind: mode, map: m, label: `${what} ${into ? "into" : "out of"} ${nameAt(m.level, m.a)}`,
      test: into ? r => key(r.d) === m.a : r => key(r.o) === m.a };
  }
  const select = m => setState({ selection: makeSelection(m), tab: state.mapMode });
  const mapSel = () => {
    const m = state.selection?.map;
    return m && (m.type === "venue" || m.level === state.mapLevel) ? m : null;
  };

  // ---------- controls
  const modeSeg = segmented([["trips", "Trips"], ["shipments", "Shipments"]], mode => {
    if (mode === state.mapMode) return;
    const patch = { mapMode: mode };
    const m = state.selection?.map;
    if (m && m.type !== "venue") {
      // keep the same city / flow selected, now measured in the other mode
      patch.selection = makeSelection(m, mode);
      patch.tab = mode;
    } else if (!state.selection) {
      patch.tab = mode; // nothing selected: show the rows the map now draws
    } // a network or event selection keeps the evidence tab it applies to
    setState(patch);
  }, "Flow type");
  const levelSeg = segmented([["city", "Cities"], ["country", "Countries"]], level => {
    if (level === state.mapLevel) return;
    setState({ mapLevel: level, ...(state.selection?.map && state.selection.map.type !== "venue" ? { selection: null } : {}) });
  }, "Map level");
  const measureSel = el("select", { "aria-label": "Line weight", onchange: () =>
    setState(state.mapMode === "trips" ? { tripMeasure: measureSel.value } : { shipMeasure: measureSel.value }) });
  const anchorSel = el("select", { "aria-label": "Date field", onchange: () =>
    setState(state.mapMode === "trips" ? { tripDate: anchorSel.value } : { shipDate: anchorSel.value }) });
  const topN = el("input", { type: "range", min: "5", step: "5", "aria-label": "Number of flows drawn" });
  topN.addEventListener("input", () => setState({ topN: +topN.value }));
  const topLabel = el("span", { class: "range-label" });
  const evBox = el("input", { type: "checkbox" });
  evBox.addEventListener("change", () => setState({ showEvents: evBox.checked }));
  const spreadBox = el("input", { type: "checkbox" });
  spreadBox.addEventListener("change", () => setState({ mapSpread: spreadBox.checked }));

  const svgWrap = el("div", { class: "map-svg" });
  const tip = el("div", { class: "tooltip", hidden: true });
  svgWrap.append(tip);
  const info = el("aside", { class: "map-info", "aria-live": "polite" });
  const legend = el("div", { class: "map-legend" });
  card.append(
    el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Geographical flows" }),
        el("p", { class: "card-sub", text: "Completed trips or received equipment between cities · click a city or a line to see its records" }))),
    el("div", { class: "map-tools" },
      el("div", { class: "tool" }, el("span", { text: "Show" }), modeSeg),
      el("label", { class: "tool" }, el("span", { text: "Line weight" }), measureSel),
      el("label", { class: "tool" }, el("span", { text: "Dated by" }), anchorSel),
      el("div", { class: "tool" }, el("span", { text: "Group by" }), levelSeg),
      el("label", { class: "tool" }, el("span", {}, "Lines drawn: ", topLabel), topN),
      el("label", { class: "tool check" }, evBox, el("span", { text: "Event venues" })),
      el("label", { class: "tool check" }, spreadBox, el("span", { text: "Spread cities (schematic)" }))),
    el("div", { class: "map-body" }, svgWrap, info),
    legend);

  const svg = d3.select(svgWrap).insert("svg", ":first-child").attr("role", "img")
    .attr("aria-label", "Map of flows between fictional cities");
  let rows = [], flows = [], venues = [], width = 0;

  function compute() {
    rows = flowRows(db, state);
    flows = aggregateFlows(db, state, rows);
    // same rule as the Q2 city comparison: confirmed events only (the drill is excluded),
    // check-ins narrowed by the organization / project filters
    const who = personTest(db, state);
    const evs = eventsFiltered(db, { ...state, selection: null }).filter(e => e.status === "confirmed");
    venues = d3.rollups(evs, v => ({
      events: v.length,
      checkins: d3.sum(v, e => (who ? e.attendees.filter(p => who(p, e.day)).length : e.attendees.length)),
    }), e => e.loc).map(([loc, s]) => ({ loc, ...s }));
  }

  // ---------- drawing
  function render() {
    width = svgWrap.clientWidth || 700;
    const height = Math.round(Math.max(360, Math.min(520, width * 0.62)));
    svg.attr("width", width).attr("height", height);
    svg.selectAll("*").remove();
    const level = state.mapLevel, measure = flowMeasure(state), sel = mapSel();
    // true coordinates, or (schematic) each city pushed SPREAD× further from its country's centre
    const centre = db.countries.map((c, ci) => {
      const ls = db.locations.filter(l => l.country === ci);
      return [d3.mean(ls, l => l.lon), d3.mean(ls, l => l.lat)];
    });
    const coords = db.locations.map(l => {
      if (!state.mapSpread) return [l.lon, l.lat];
      const [cx, cy] = centre[l.country];
      return [cx + (l.lon - cx) * SPREAD, cy + (l.lat - cy) * SPREAD];
    });
    const proj = d3.geoMercator().fitExtent([[48, 40], [width - 70, height - 28]], { type: "MultiPoint", coordinates: coords });
    const cityXY = coords.map(c => proj(c));
    const countryXY = db.countries.map((c, ci) => {
      const pts = cityXY.filter((_, i) => countryOf(i) === ci);
      return [d3.mean(pts, p => p[0]), d3.mean(pts, p => p[1])];
    });
    const xy = level === "country" ? countryXY : cityXY;

    svg.append("rect").attr("class", "map-bg").attr("width", width).attr("height", height)
      .on("click", () => { if (state.selection?.map) setState({ selection: null }); });
    if (!state.mapSpread) {
      svg.append("path").attr("class", "graticule")
        .attr("d", d3.geoPath(proj)(d3.geoGraticule().step([1, 1]).extent([[-38, 33], [-20, 44]])()));
    }

    // country groupings (not borders): a soft box around each country's four cities
    const groups = svg.append("g").attr("class", "country-groups");
    if (level === "city") db.countries.forEach((c, ci) => {
      const pts = cityXY.filter((_, i) => countryOf(i) === ci);
      const [x0, x1] = d3.extent(pts, p => p[0]), [y0, y1] = d3.extent(pts, p => p[1]);
      groups.append("rect").attr("x", x0 - 22).attr("y", y0 - 26).attr("width", x1 - x0 + 44).attr("height", y1 - y0 + 44).attr("rx", 14);
      groups.append("text").attr("x", x0 - 16).attr("y", y0 - 32).text(c.name);
    });

    // node sizes: cities by tier; countries by the weight that stays inside the country
    const internal = new Map(flows.filter(f => f.a === f.b).map(f => [f.a, f.w]));
    const rCountry = d3.scaleSqrt([0, d3.max(internal.values()) || 1], [5, 26]);
    const radius = i => (level === "country" ? rCountry(internal.get(i) || 0) : db.locations[i].tier === "hub" ? 6.5 : 4.5);

    // which flows to draw: the largest topN between different places, plus every flow of a selected place
    const between = flows.filter(f => f.a !== f.b).sort((p, q) => q.w - p.w);
    const total = d3.sum(between, f => f.w);
    let drawn = between.slice(0, state.topN);
    const nTop = drawn.length, topShare = d3.sum(drawn, f => f.w) / (total || 1);
    const touches = f => sel && sel.type === "city" && (sel.dir === "out" ? f.a === sel.a : f.b === sel.a);
    if (sel?.type === "city") drawn = [...new Set([...drawn, ...between.filter(touches)])];
    const isSelFlow = f => sel?.type === "flow" && f.a === sel.a && f.b === sel.b;
    if (sel?.type === "flow" && !drawn.some(isSelFlow)) drawn.push(...between.filter(isSelFlow));
    const wScale = d3.scaleLinear([0, d3.max(drawn, f => f.w) || 1], [0.75, 14]);
    const related = f => (sel?.type === "city" ? touches(f) : isSelFlow(f));

    const lines = svg.append("g").attr("class", `flows ${state.mapMode}`);
    for (const f of drawn.slice().sort((p, q) => (related(p) - related(q)) || (p.w - q.w))) {
      const w = wScale(f.w);
      const g = lines.append("g").attr("class", "flow")
        .classed("dim", !!sel && sel.type !== "venue" && !related(f)).classed("on", !!sel && related(f));
      const { body, head } = geometry(xy[f.a], xy[f.b], radius(f.a), radius(f.b), w);
      g.append("path").attr("class", "flow-line").attr("d", body).attr("stroke-width", w);
      g.append("path").attr("class", "flow-head").attr("d", head);
      g.append("path").attr("class", "hit").attr("d", body).attr("stroke-width", Math.max(12, w + 8))
        .attr("tabindex", 0).attr("aria-label", flowText(f, level))
        .on("pointermove", ev => showTip(ev, flowTip(f, level)))
        .on("pointerleave", hideTip)
        .on("click", () => select({ type: "flow", level, a: f.a, b: f.b }))
        .on("keydown", onActivate(() => select({ type: "flow", level, a: f.a, b: f.b })));
    }

    // event venues: ring area ~ check-ins in the window (city level)
    if (state.showEvents && level === "city") {
      const rRing = d3.scaleSqrt([0, d3.max(venues, v => v.checkins) || 1], [2, 14]);
      svg.append("g").attr("class", "venues").selectAll("circle").data(venues).join("circle")
        .attr("cx", v => cityXY[v.loc][0]).attr("cy", v => cityXY[v.loc][1])
        .attr("r", v => radius(v.loc) + 2 + rRing(v.checkins))
        .classed("on", v => sel?.type === "venue" && sel.a === v.loc)
        .on("pointermove", (ev, v) => showTip(ev, [db.locations[v.loc].name,
          [fmtInt(v.events), `event${v.events === 1 ? "" : "s"} held ${rangeLabel(state.range)}`],
          [fmtInt(v.checkins), "check-ins"], ["", "click to list them"]]))
        .on("pointerleave", hideTip)
        .on("click", (ev, v) => setState({ tab: "events", selection: {
          kind: "events", map: { type: "venue", a: v.loc }, label: `Events at ${db.locations[v.loc].name}`, test: e => e.loc === v.loc } }));
    }

    // places
    const ids = level === "country" ? d3.range(nCountries) : d3.range(db.locations.length);
    const nodes = svg.append("g").attr("class", "nodes").selectAll("g").data(ids).join("g")
      .attr("class", i => `node ${level === "country" ? "country" : db.locations[i].tier}`)
      .classed("on", i => sel?.type === "city" && sel.a === i)
      .attr("transform", i => `translate(${xy[i]})`)
      .attr("tabindex", 0).attr("role", "button").attr("aria-label", i => nameAt(level, i))
      .on("pointermove", (ev, i) => showTip(ev, placeTip(i, level)))
      .on("pointerleave", hideTip)
      .on("click", (ev, i) => select({ type: "city", level, a: i, dir: sel?.type === "city" ? sel.dir : "in" }))
      .on("keydown", (ev, i) => onActivate(() => select({ type: "city", level, a: i, dir: "in" }))(ev));
    nodes.append("circle").attr("r", radius);
    nodes.append("text").attr("x", i => radius(i) + 4).attr("y", 4).text(i => nameAt(level, i));

    renderLegend(measure, nTop, drawn.length - nTop, between.length, topShare, wScale, level);
  }

  function geometry(p0, p1, r0, r1, w) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dist = Math.hypot(dx, dy) || 1;
    const bend = Math.min(0.2 * dist, 55);
    const c = [(p0[0] + p1[0]) / 2 - (dy / dist) * bend, (p0[1] + p1[1]) / 2 + (dx / dist) * bend];
    const unit = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const u0 = unit(p0, c), u1 = unit(c, p1);
    const start = [p0[0] + u0[0] * (r0 + 1.5), p0[1] + u0[1] * (r0 + 1.5)];
    const tipPt = [p1[0] - u1[0] * (r1 + 2), p1[1] - u1[1] * (r1 + 2)];
    const len = 5 + w * 0.8, half = 3 + w * 0.55;
    const base = [tipPt[0] - u1[0] * len, tipPt[1] - u1[1] * len];
    const perp = [-u1[1], u1[0]];
    return {
      body: `M${start}Q${c} ${base}`,
      head: `M${tipPt}L${base[0] + perp[0] * half},${base[1] + perp[1] * half}L${base[0] - perp[0] * half},${base[1] - perp[1] * half}Z`,
    };
  }

  // ---------- text for tooltips, the info panel and the legend
  const anchorWord = () => DATE_LABEL[state.mapMode === "trips" ? state.tripDate : state.shipDate];
  function flowText(f, level) {
    return `${nameAt(level, f.a)} to ${nameAt(level, f.b)}: ${fmtInt(f.w)} ${flowMeasure(state).unit}`;
  }
  function flowValues(f) {
    return state.mapMode === "trips"
      ? [[fmtInt(f.count), "trip legs"], [fmtInt(f.travellers), "distinct travellers"]]
      : [[fmtInt(f.units), "equipment units"], [fmtInt(f.count), "consignments"]];
  }
  function flowTip(f, level) {
    return [`${nameAt(level, f.a)} → ${nameAt(level, f.b)}`, ...flowValues(f),
      ["", `${anchorWord()} ${rangeLabel(state.range)} · click for records`]];
  }
  function placeTotals(i, level) {
    const key = level === "country" ? countryOf : x => x;
    const inRows = rows.filter(r => key(r.d) === i), outRows = rows.filter(r => key(r.o) === i);
    return {
      inCount: inRows.length, outCount: outRows.length,
      inUnits: d3.sum(inRows, r => r.qty || 0), outUnits: d3.sum(outRows, r => r.qty || 0),
      inPeople: new Set(inRows.map(r => r.p)).size, outPeople: new Set(outRows.map(r => r.p)).size,
    };
  }
  function placeTip(i, level) {
    const t = placeTotals(i, level);
    const sub = level === "country" ? "country" : `${db.countries[countryOf(i)].name} · ${db.locations[i].tier}`;
    return state.mapMode === "trips"
      ? [`${nameAt(level, i)} (${sub})`, [fmtInt(t.inCount), "trip legs in"], [fmtInt(t.outCount), "trip legs out"], ["", "click to select"]]
      : [`${nameAt(level, i)} (${sub})`, [fmtInt(t.inUnits), "units received"], [fmtInt(t.outUnits), "units dispatched"], ["", "click to select"]];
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

  function renderInfo() {
    const sel = mapSel(), level = state.mapLevel, trips = state.mapMode === "trips";
    const dates = `${anchorWord()} ${rangeLabel(state.range)}`;
    const kv = (label, value) => el("div", { class: "kv" }, el("span", { text: label }), el("strong", { text: value }));
    const clear = el("button", { type: "button", class: "btn btn-small", text: "Clear selection", onclick: () => setState({ selection: null }) });
    const out = [];
    if (sel?.type === "city") {
      const t = placeTotals(sel.a, level);
      const loc = level === "city" ? db.locations[sel.a] : null;
      out.push(el("h3", { text: nameAt(level, sel.a) }),
        el("p", { class: "hint", text: loc ? `${db.countries[loc.country].name} · ${loc.tier} city · ${fmtInt(loc.residents)} residents` : "Country (all four cities)" }));
      if (trips) out.push(kv("Trip legs in", fmtInt(t.inCount)), kv("Distinct travellers in", fmtInt(t.inPeople)), kv("Trip legs out", fmtInt(t.outCount)));
      else out.push(kv("Equipment units received", fmtInt(t.inUnits)), kv("Consignments received", fmtInt(t.inCount)), kv("Units dispatched", fmtInt(t.outUnits)));
      if (level === "city") {
        const v = venues.find(x => x.loc === sel.a);
        out.push(kv("Events held here", v ? fmtInt(v.events) : "0"), kv("Check-ins", v ? fmtInt(v.checkins) : "0"));
      }
      const dirSeg = segmented([["in", trips ? "Arrivals" : "Received"], ["out", trips ? "Departures" : "Dispatched"]],
        dir => select({ ...sel, dir }), "Records to list");
      dirSeg.sync(sel.dir || "in");
      out.push(el("p", { class: "hint", text: dates }), el("div", { class: "field" }, el("span", { class: "field-label", text: "Evidence lists" }), dirSeg), clear);
    } else if (sel?.type === "flow") {
      const f = flows.find(x => x.a === sel.a && x.b === sel.b) || { count: 0, units: 0, travellers: 0 };
      const back = flows.find(x => x.a === sel.b && x.b === sel.a) || { count: 0, units: 0, travellers: 0 };
      out.push(el("h3", { text: `${nameAt(level, sel.a)} → ${nameAt(level, sel.b)}` }),
        ...flowValues(f).map(([v, l]) => kv(l, v)),
        el("p", { class: "hint", text: `Opposite direction: ${flowValues(back).map(([v, l]) => `${v} ${l}`).join(", ")}` }),
        el("p", { class: "hint", text: dates }), clear);
    } else if (sel?.type === "venue") {
      out.push(el("h3", { text: `Events at ${db.locations[sel.a].name}` }), el("p", { class: "hint", text: "Listed in the evidence panel." }), clear);
    } else {
      const people = new Set(rows.map(r => r.p)).size;
      out.push(el("h3", { text: "All flows in view" }),
        ...(trips ? [kv("Trip legs", fmtInt(rows.length)), kv("Distinct travellers", fmtInt(people))]
          : [kv("Consignments", fmtInt(rows.length)), kv("Equipment units", fmtInt(d3.sum(rows, r => r.qty)))]),
        el("p", { class: "hint", text: dates }),
        el("p", { class: "hint", text: "Click a city to see its flows in and out, or a line for the records behind it." }));
      if (!trips && (state.org || state.project >= 0)) {
        out.push(el("p", { class: "hint warn-text", text: "Organization and project filters do not apply: shipments record no person." }));
      }
    }
    if (!rows.length) out.unshift(el("p", { class: "empty-title", text: "No records match the current filters." }));
    info.replaceChildren(...out);
  }

  function renderLegend(measure, shown, extra, total, share, wScale, level) {
    const max = wScale.domain()[1];
    const samples = [...new Set([max, max / 2, max / 8].map(v => Math.max(1, Math.round(v))))];
    const key = el("span", { class: "width-key" }, samples.map(v => el("span", { class: "wk" },
      el("span", { class: `wk-line ${state.mapMode}`, style: `height:${wScale(v).toFixed(1)}px` }), fmtInt(v))));
    const lines = [
      el("p", {}, el("strong", { text: `Line width = ${measure.unit}` }),
        ` per origin → destination, dated by ${anchorWord()} (${rangeLabel(state.range)}). Arrowhead marks the destination. `, key),
      el("p", { class: "hint", text: (shown < total
        ? `Showing the ${shown} largest of ${total} flows between different ${level === "country" ? "countries" : "cities"} (${Math.round(share * 100)}% of ${measure.unit}). Smaller flows are left off the map but stay in the evidence list.`
        : `Showing all ${total} flows between different ${level === "country" ? "countries" : "cities"}.`)
        + (extra ? ` Plus ${extra} smaller flow${extra === 1 ? "" : "s"} of the selected place, so all of its flows are drawn.` : "") }),
    ];
    if (level === "country") lines.push(el("p", { class: "hint", text: `Circle area = ${measure.unit} that stay within the country.` }));
    if (measure.key === "travellers") lines.push(el("p", { class: "hint", text: "Distinct travellers are counted per flow; someone on several flows counts once on each." }));
    if (state.showEvents && level === "city") lines.push(el("p", { class: "hint", text: "Dashed rings: venues of confirmed events held in the window (the drill E047 is excluded); ring size = check-ins, narrowed by the organization/project filters." }));
    lines.push(el("p", { class: "hint", text: state.mapSpread
      ? `Schematic: each city is drawn ${SPREAD}× further from its country's centre so lines can be read; countries stay at their true positions. Untick "Spread cities" for the true coordinates.`
      : "Fictional coordinates (dotted grid = 1° of longitude/latitude). No borders are recorded; shaded boxes only group each country's four cities." }));
    legend.replaceChildren(lines[0], howTo("map", ...lines.slice(1)));
  }

  function syncControls() {
    const mode = state.mapMode;
    modeSeg.sync(mode);
    levelSeg.sync(state.mapLevel);
    measureSel.replaceChildren(...MEASURES[mode].map(([v, t]) => el("option", { value: v, text: t })));
    measureSel.value = mode === "trips" ? state.tripMeasure : state.shipMeasure;
    anchorSel.replaceChildren(...ANCHORS[mode].map(([v, t]) => el("option", { value: v, text: t })));
    anchorSel.value = mode === "trips" ? state.tripDate : state.shipDate;
    const nBetween = flows.filter(f => f.a !== f.b).length;
    const max = Math.max(5, Math.ceil(nBetween / 5) * 5);
    topN.max = String(max);
    topN.value = String(Math.min(state.topN, max));
    topLabel.textContent = state.topN >= nBetween ? `all ${nBetween}` : `top ${state.topN}`;
    evBox.checked = state.showEvents;
    evBox.disabled = state.mapLevel === "country";
    spreadBox.checked = state.mapSpread;
    spreadBox.disabled = state.mapLevel === "country";
    card.classList.toggle("mode-shipments", mode === "shipments");
  }

  const RECOMPUTE = ["range", "org", "project", "country", "tier", "mapMode", "mapLevel", "tripMeasure", "shipMeasure", "tripDate", "shipDate"];
  subscribe(changed => {
    const recompute = RECOMPUTE.some(k => changed.has(k));
    if (recompute) compute();
    if (recompute || ["topN", "showEvents", "mapSpread", "selection"].some(k => changed.has(k))) {
      syncControls();
      render();
      renderInfo();
    }
  });
  compute();
  syncControls();
  render();
  renderInfo();
  new ResizeObserver(() => { if (Math.abs(svgWrap.clientWidth - width) > 4) render(); }).observe(svgWrap);
}
