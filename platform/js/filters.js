/* 4.1 Sidebar filters. Every control writes to the shared state; the sidebar
   re-reads the state after each change so it always shows the active filters,
   including dates set by brushing the timeline. */
import { state, setState, resetState, subscribe } from "./state.js";
import { el, fmtISO, isoToDay, NDAYS, TOPIC_LABELS, rangeLabel, clamp, fmtInt } from "./util.js";

// [button, start, end, tooltip]: H = half of the year, Q = quarter (not the investigation questions)
const PRESETS = [
  ["Year", 0, 365, "Whole year: 1 Jan – 31 Dec 2025"],
  ["H1", 0, 181, "First half of 2025: 1 Jan – 30 Jun"], ["H2", 181, 365, "Second half of 2025: 1 Jul – 31 Dec"],
  ["Q1", 0, 90, "Quarter 1: 1 Jan – 31 Mar"], ["Q2", 90, 181, "Quarter 2: 1 Apr – 30 Jun"],
  ["Q3", 181, 273, "Quarter 3: 1 Jul – 30 Sep"], ["Q4", 273, 365, "Quarter 4: 1 Oct – 31 Dec"],
];
const MONTHS = d3.range(12).map(m => {
  const start = isoToDay(`2025-${String(m + 1).padStart(2, "0")}-01`);
  const end = m === 11 ? NDAYS : isoToDay(`2025-${String(m + 2).padStart(2, "0")}-01`);
  return [d3.utcFormat("%B")(new Date(Date.UTC(2025, m, 1))), start, end];
});

function field(label, control, hint) {
  // a <label> would forward clicks to the first button of a button group, so groups get a <div>
  const tag = control.tagName === "DIV" ? "div" : "label";
  return el(tag, { class: "field" }, el("span", { class: "field-label", text: label }), control,
    hint ? el("span", { class: "hint", text: hint }) : null);
}

function select(options, onChange) {
  const s = el("select", { onchange: () => onChange(s.value) });
  for (const [value, label, cls] of options) s.append(el("option", { value, text: label, class: cls }));
  return s;
}

export function initFilters(db, root) {
  const nbsp = "   ";

  // ---- dates
  const start = el("input", { type: "date", min: "2025-01-01", max: "2025-12-31", "aria-label": "Start date" });
  const end = el("input", { type: "date", min: "2025-01-01", max: "2025-12-31", "aria-label": "End date (inclusive)" });
  // moving one end past the other drags the other end along (always at least one day)
  start.addEventListener("change", () => {
    if (!start.value) return;
    const a = clamp(isoToDay(start.value), 0, NDAYS - 1);
    setState({ range: [a, Math.max(state.range[1], a + 1)] });
  });
  end.addEventListener("change", () => {
    if (!end.value) return;
    const b = clamp(isoToDay(end.value) + 1, 1, NDAYS);
    setState({ range: [Math.min(state.range[0], b - 1), b] });
  });
  const presetRow = el("div", { class: "chips" },
    PRESETS.map(([label, a, b, tip]) => el("button", {
      type: "button", class: "chip", "data-range": `${a},${b}`, text: label, title: tip, "aria-label": tip,
      onclick: () => setState({ range: [a, b] }),
    })));
  const monthSel = select([["", "Pick a month…"], ...MONTHS.map(([name, a, b]) => [`${a},${b}`, name])], v => {
    if (v) setState({ range: v.split(",").map(Number) });
  });
  const dateSummary = el("p", { class: "hint" });

  // ---- account type
  const accounts = [["all", "All"], ["human", "People"], ["service", "Service"]];
  const accountSeg = el("div", { class: "segmented", role: "radiogroup", "aria-label": "Account type" },
    accounts.map(([value, label]) => el("button", {
      type: "button", role: "radio", "data-value": value, text: label,
      onclick: () => setState({ account: value }),
    })));

  // ---- topic, organization, project, places
  const topicSel = select([["-1", "All topics"], ...TOPIC_LABELS.map((t, i) => [String(i), t])],
    v => setState({ topic: +v }));

  const orgOptions = [["", "All organizations"]];
  for (const c of db.consortia) {
    orgOptions.push([c.id, c.name, "opt-consortium"]);
    for (const inst of db.children.get(c.id) || []) {
      orgOptions.push([inst.id, nbsp + inst.name, "opt-institute"]);
      for (const unit of db.children.get(inst.id) || []) orgOptions.push([unit.id, nbsp + nbsp + unit.name.replace(inst.name + " ", ""), "opt-unit"]);
    }
  }
  const orgSel = select(orgOptions, v => setState({ org: v }));

  const projSel = select([["-1", "Everyone"], ...db.projects.map((p, i) => [String(i), `${p.id} ${p.name}`])],
    v => setState({ project: +v, ...(+v < 0 ? { projectFellow: false } : {}) }));
  const fellowBox = el("input", { type: "checkbox" });
  fellowBox.addEventListener("change", () => setState({ projectFellow: fellowBox.checked }));
  const fellowLabel = el("label", { class: "check-field" }, fellowBox,
    el("span", { text: "Only messages to fellow members of this project" }));
  const countrySel = select([["-1", "All countries"], ...db.countries.map((c, i) => [String(i), c.name])],
    v => setState({ country: +v }));
  const tierSel = select([["", "All cities"], ["hub", "Hub cities (6)"], ["secondary", "Secondary cities (18)"]],
    v => setState({ tier: v }));

  // ---- active selection + reset
  const selBox = el("div", { class: "selection-box" });
  const resetBtn = el("button", { type: "button", class: "btn btn-small", text: "Reset all", title: "Clear every filter and selection", onclick: resetState });
  // collapsible group: a <details> so long sections can be folded away
  function group(title, open, ...kids) {
    return el("details", { class: "filter-group", open }, el("summary", { text: title }), ...kids);
  }
  const placesGroup = group("Places", false,
    field("Country", countrySel),
    field("City type", tierSel, "Trip and shipment destinations, event venues."));
  const selGroup = group("Active selection", true, selBox);

  root.append(
    el("div", { class: "sidebar-head" }, el("h2", { class: "sidebar-title", text: "Filters" }), resetBtn),
    el("p", { class: "hint", text: "Shared by every view · dates in UTC" }),
    group("Date range", true,
      el("div", { class: "date-row" }, field("From", start), field("To (inclusive)", end)),
      presetRow, el("p", { class: "hint", text: "H = half year · Q = quarter (hover for dates)" }), monthSel, dateSummary),
    group("Messages", true,
      field("Account type", accountSeg),
      field("Topic", topicSel)),
    group("People", true,
      field("Organization", orgSel, "Messages to or from this branch; trips and check-ins by its people."),
      field("Project", projSel, "Its members, while their membership is active."),
      fellowLabel),
    placesGroup,
    selGroup,
    el("p", { class: "hint data-release", text: `Data: preprocessed ${db.manifest.built_utc.slice(0, 10)} · ${fmtInt(db.nMsg)} messages · row counts checked` }),
  );

  function sync() {
    const [a, b] = state.range;
    start.value = fmtISO(a);
    end.value = fmtISO(b - 1);
    for (const chip of presetRow.children) chip.classList.toggle("on", chip.dataset.range === `${a},${b}`);
    monthSel.value = MONTHS.some(([, ma, mb]) => ma === a && mb === b) ? `${a},${b}` : "";
    dateSummary.textContent = `${rangeLabel(state.range)} · ${b - a} days`;
    for (const btn of accountSeg.children) btn.setAttribute("aria-checked", btn.dataset.value === state.account);
    topicSel.value = String(state.topic);
    orgSel.value = state.org;
    projSel.value = String(state.project);
    fellowBox.checked = state.projectFellow;
    fellowBox.disabled = state.project < 0;
    fellowLabel.classList.toggle("disabled", state.project < 0);
    countrySel.value = String(state.country);
    tierSel.value = state.tier;
    selBox.replaceChildren(state.selection
      ? el("div", { class: "selection-chip" }, el("span", { text: state.selection.label }),
          el("button", { type: "button", class: "chip-x", "aria-label": "Clear selection", text: "×",
            onclick: () => setState({ selection: null }) }))
      : el("p", { class: "hint", text: "None." }));
    selGroup.hidden = !state.selection;
    // a group holding an active filter opens, so no filter is ever hidden from view
    if (state.country >= 0 || state.tier) placesGroup.open = true;
  }
  subscribe(sync);
  sync();
}
