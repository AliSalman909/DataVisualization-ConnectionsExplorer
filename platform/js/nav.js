/* Sticky view bar. Tabs choose which view is shown between the timeline (always on top)
   and the evidence records (always at the bottom); filters and selections carry across
   every view. The right side shows the current scope: dates, period A, active filters and
   the selection, with shortcuts to its records and to Reset. */
import { state, setState, resetState, subscribe } from "./state.js";
import { describeFilters } from "./query.js";
import { el, rangeLabel } from "./util.js";

export const VIEWS = [
  ["compare", "Questions", "The two investigation questions and their comparisons"],
  ["map", "Map", "Trips and shipments between cities"],
  ["network", "Network", "Who messaged whom, by institute or unit"],
  ["tree", "Organization tree", "Consortium → institute → unit, with project members"],
];

export function initNav(db, nav) {
  const tabs = el("div", { class: "view-tabs", role: "tablist", "aria-label": "Views" },
    VIEWS.map(([id, label, title]) => el("button", {
      type: "button", role: "tab", class: "view-tab", "data-view": id, text: label, title, "aria-controls": id,
      onclick: () => {
        setState({ view: id });
        // bring the view into sight if the page is scrolled past it
        const card = document.getElementById(id);
        if (card.getBoundingClientRect().top < 0 || card.getBoundingClientRect().top > window.innerHeight * 0.6) {
          card.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      },
    })));
  const scope = el("div", { class: "viewnav-scope" });
  nav.append(tabs, scope);

  function sync() {
    for (const [id] of VIEWS) document.getElementById(id).hidden = id !== state.view;
    for (const b of tabs.children) b.setAttribute("aria-selected", b.dataset.view === state.view);

    const filters = describeFilters(db, state, { includeDates: false }).filter(f => !f.startsWith("selection:"));
    const parts = [el("span", { class: "scope-dates", title: "Active dates (all views)", text: rangeLabel(state.range) })];
    if (state.pinned) parts.push(el("span", { class: "scope-tag", text: `A: ${rangeLabel(state.pinned)}` }));
    if (filters.length) parts.push(el("span", { class: "scope-tag", title: filters.join("\n"), text: `${filters.length} filter${filters.length > 1 ? "s" : ""}` }));
    if (state.selection) {
      parts.push(el("span", { class: "scope-sel" },
        el("span", { class: "scope-sel-label", text: state.selection.label, title: state.selection.label }),
        el("button", { type: "button", class: "btn btn-small", text: "Records ↓",
          onclick: () => document.getElementById("evidence").scrollIntoView({ behavior: "smooth", block: "start" }) }),
        el("button", { type: "button", class: "chip-x", "aria-label": "Clear selection", text: "×", onclick: () => setState({ selection: null }) })));
    }
    if (filters.length || state.selection || state.pinned || state.range[0] !== 0 || state.range[1] !== 365) {
      parts.push(el("button", { type: "button", class: "btn btn-small", text: "Reset", onclick: resetState }));
    }
    scope.replaceChildren(...parts);
  }
  subscribe(sync);
  sync();
}
