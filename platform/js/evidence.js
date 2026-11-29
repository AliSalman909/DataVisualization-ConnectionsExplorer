/* 4.3 Evidence panel: the source rows behind the current filters and selection.
   IDs are the original ones (M000001, R00001, S00001, E001), so any row can be
   looked up in the raw CSVs. The tab counts are computed from exactly these rows. */
import { state, setState, resetState, subscribe } from "./state.js";
import {
  messagesInRange, tripsFiltered, shipmentsFiltered, eventsFiltered, personTest, describeFilters, DATE_LABEL,
} from "./query.js";
import {
  el, fmtInt, fmtTs, fmtISO, msgId, rangeLabel, debounce, downloadCSV, onActivate, TOPIC_LABELS,
} from "./util.js";

const PAGE = 200;
const TABS = [
  ["messages", "Messages"], ["trips", "Trips"], ["shipments", "Shipments"], ["events", "Events"],
];

export function initEvidence(db, card) {
  const loc = i => db.locations[i].name;
  const unitName = p => db.units[db.pUnit[p]].name;
  const personCell = p => el("td", {},
    el("span", { class: "mono", text: db.pId[p] }),
    el("span", { class: "cell-sub", text: db.pSvc[p] ? "service account" : unitName(p) }));

  // ---------- column definitions: [header, cell(row) -> node|string, csv(row) -> value]
  const COLS = {
    messages: [
      ["Message", i => mono(msgId(db.mN[i])), i => msgId(db.mN[i])],
      ["Sent (UTC)", i => mono(fmtTs(db.mTs[i])), i => fmtTs(db.mTs[i])],
      ["From", i => personCell(db.mS[i]), i => db.pId[db.mS[i]]],
      ["To", i => personCell(db.mR[i]), i => db.pId[db.mR[i]]],
      ["Topic", i => TOPIC_LABELS[db.mTopic[i]], i => TOPIC_LABELS[db.mTopic[i]]],
      ["Place mentioned", i => (db.mLoc[i] >= 0 ? loc(db.mLoc[i]) : "—"), i => (db.mLoc[i] >= 0 ? db.locations[db.mLoc[i]].id : "")],
      ["Text", i => el("td", { class: "text-cell", text: db.texts[db.mText[i]] }), i => db.texts[db.mText[i]]],
    ],
    trips: [
      ["Trip", t => mono(t.id), t => t.id],
      ["Traveller", t => personCell(t.p), t => db.pId[t.p]],
      ["From", t => loc(t.o), t => db.locations[t.o].id],
      ["To", t => loc(t.d), t => db.locations[t.d].id],
      ["Departed", t => mono(fmtISO(t.dep)), t => fmtISO(t.dep)],
      ["Arrived", t => mono(fmtISO(t.arr)), t => fmtISO(t.arr)],
      ["Purpose", t => t.purpose, t => t.purpose],
    ],
    shipments: [
      ["Shipment", s => mono(s.id), s => s.id],
      ["From", s => loc(s.o), s => db.locations[s.o].id],
      ["To", s => loc(s.d), s => db.locations[s.d].id],
      ["Dispatched", s => mono(fmtISO(s.dis)), s => fmtISO(s.dis)],
      ["Received", s => mono(fmtISO(s.rec)), s => fmtISO(s.rec)],
      ["Purpose", s => s.purpose, s => s.purpose],
      ["Units", s => el("td", { class: "num", text: s.qty }), s => s.qty],
    ],
    events: [
      ["Event", e => mono(e.id), e => e.id],
      ["Venue", e => loc(e.loc), e => db.locations[e.loc].id],
      ["Date", e => mono(fmtISO(e.day)), e => fmtISO(e.day)],
      ["Kind", e => e.kind, e => e.kind],
      ["Status", e => (e.status === "drill" ? el("td", {}, el("span", { class: "badge", text: "drill" })) : "confirmed"), e => e.status],
      ["Check-ins", e => el("td", { class: "num", text: checkinLabel(e) }), e => e.attendees.length],
    ],
  };
  const mono = text => el("td", { class: "mono", text });

  // ---------- layout
  const selBanner = el("div", { class: "sel-banner", hidden: true });
  const tabBar = el("div", { class: "tabs", role: "tablist" });
  const tabBtns = Object.fromEntries(TABS.map(([key, label]) => {
    const b = el("button", { type: "button", role: "tab", class: "tab", onclick: () => setState({ tab: key }) },
      el("span", { text: label }), el("span", { class: "tab-count" }));
    tabBar.append(b);
    return [key, b];
  }));
  const topicSel = el("select", { "aria-label": "Topic", onchange: () => setState({ topic: +topicSel.value }) },
    el("option", { value: "-1", text: "All topics" }),
    TOPIC_LABELS.map((t, i) => el("option", { value: String(i), text: t })));
  const search = el("input", { type: "search", placeholder: "Search message text…", "aria-label": "Search message text" });
  let ownSearch = false; // true while the search box itself is updating the state
  const applySearch = debounce(() => { ownSearch = true; setState({ search: search.value }); ownSearch = false; }, 200);
  search.addEventListener("input", applySearch);
  const msgTools = el("div", { class: "msg-tools" },
    el("label", { class: "inline-field" }, el("span", { text: "Topic (all views)" }), topicSel),
    el("label", { class: "inline-field grow" }, el("span", { text: "Search text (this list only)" }), search));
  const summary = el("p", { class: "summary" });
  const note = el("p", { class: "hint" });
  const dlBtn = el("button", { type: "button", class: "btn btn-small", text: "Download CSV", onclick: download });
  const tableWrap = el("div", { class: "table-wrap" });
  const moreBtn = el("button", { type: "button", class: "btn btn-small", onclick: () => { shown += PAGE; renderTable(); } });
  card.append(
    el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Evidence records" }),
        el("p", { class: "card-sub", text: "Source rows behind the current filters and selection · IDs match the original CSV files" })),
      el("div", { class: "card-tools" }, dlBtn)),
    selBanner, tabBar, msgTools, el("div", { class: "summary-row" }, summary), note, tableWrap,
    el("div", { class: "more-row" }, moreBtn));

  // ---------- data for the current state
  let textMask = null, lastSearch = null;
  let rows = { messages: [], trips: [], shipments: [], events: [] };
  let shown = PAGE, attendeeFilter = null;
  const open = new Set(); // expanded events

  function checkinLabel(e) {
    if (!attendeeFilter) return fmtInt(e.attendees.length);
    const match = e.attendees.filter(p => attendeeFilter(p, e.day)).length;
    return `${fmtInt(match)} of ${fmtInt(e.attendees.length)}`;
  }

  function compute() {
    const q = state.search.trim().toLowerCase();
    if (q !== lastSearch) {
      lastSearch = q;
      textMask = q ? Uint8Array.from(db.texts, t => (t.toLowerCase().includes(q) ? 1 : 0)) : null;
    }
    attendeeFilter = personTest(db, state);
    rows = {
      messages: messagesInRange(db, state, textMask),
      trips: tripsFiltered(db, state),
      shipments: shipmentsFiltered(db, state),
      events: eventsFiltered(db, state),
    };
  }

  function renderHeader() {
    const tab = state.tab, r = rows[tab], dates = rangeLabel(state.range);
    for (const [key, btn] of Object.entries(tabBtns)) {
      btn.setAttribute("aria-selected", key === tab);
      btn.lastChild.textContent = fmtInt(rows[key].length);
    }
    msgTools.hidden = tab !== "messages";
    topicSel.value = String(state.topic);

    if (state.selection) {
      selBanner.hidden = false;
      selBanner.replaceChildren(el("span", { text: `Selected: ${state.selection.label}` }),
        el("button", { type: "button", class: "btn btn-small", text: "Clear selection", onclick: () => setState({ selection: null }) }));
    } else selBanner.hidden = true;

    if (tab === "messages") {
      summary.textContent = `${fmtInt(r.length)} messages sent ${dates} · date field: send time (UTC)`
        + (state.search.trim() ? ` · text contains "${state.search.trim()}"` : "");
      note.textContent = "Country and city-type filters apply to places (trips, shipments, events), not to messages.";
    } else if (tab === "trips") {
      const travellers = new Set(r.map(t => t.p)).size;
      const anchor = DATE_LABEL[state.tripDate];
      summary.textContent = `${fmtInt(r.length)} trip legs by ${fmtInt(travellers)} distinct travellers · ${state.tripDate === "dep" ? "departing" : "arriving"} ${dates} · date field: ${anchor}`;
      note.textContent = "Account-type and topic filters apply to messages only. Country and city type match the destination.";
    } else if (tab === "shipments") {
      const units = d3.sum(r, s => s.qty);
      summary.textContent = `${fmtInt(r.length)} consignments · ${fmtInt(units)} equipment units · ${state.shipDate === "dis" ? "dispatched" : "received"} ${dates} · date field: ${DATE_LABEL[state.shipDate]}`;
      note.textContent = "Organization and project filters do not apply: a shipment records no person. Country and city type match the destination.";
    } else {
      const drills = r.filter(e => e.status === "drill").length;
      const checkins = d3.sum(r, e => e.attendees.length);
      summary.textContent = `${fmtInt(r.length)} events${drills ? ` (${drills} drill)` : ""} · ${fmtInt(checkins)} check-ins · held ${dates} · date field: event date`;
      note.textContent = (attendeeFilter ? "Check-ins column shows how many match the organization/project filters. " : "")
        + "Click an event to list its check-ins. A check-in records attendance, not why someone travelled.";
    }
  }

  function renderTable() {
    const tab = state.tab, r = rows[tab], cols = COLS[tab];
    if (!r.length) {
      const active = describeFilters(db, state);
      tableWrap.replaceChildren(el("div", { class: "empty" },
        el("p", { class: "empty-title", text: `No ${tab} match the current filters.` }),
        el("p", { class: "hint", text: active.length ? `Active: ${active.join(" · ")}` : "" }),
        state.search.trim() && tab === "messages" ? el("p", { class: "hint", text: `Text search: "${state.search.trim()}"` }) : null,
        el("button", { type: "button", class: "btn", text: "Reset filters", onclick: resetState })));
      moreBtn.hidden = true;
      return;
    }
    const n = Math.min(shown, r.length);
    const tbody = el("tbody");
    for (let k = 0; k < n; k++) {
      const row = r[k];
      const tr = el("tr", {}, cols.map(([, cell]) => {
        const v = cell(row);
        return v?.nodeType ? v : el("td", { text: v });
      }));
      tbody.append(tr);
      if (tab === "events") {
        tr.classList.add("clickable");
        tr.tabIndex = 0;
        const toggle = () => { open.has(row.id) ? open.delete(row.id) : open.add(row.id); renderTable(); };
        tr.addEventListener("click", toggle);
        tr.addEventListener("keydown", onActivate(toggle));
        if (open.has(row.id)) tbody.append(attendeeRow(row, cols.length));
      }
    }
    tableWrap.replaceChildren(el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, cols.map(([h]) => el("th", { text: h })))), tbody));
    moreBtn.hidden = n >= r.length;
    moreBtn.textContent = `Showing ${fmtInt(n)} of ${fmtInt(r.length)} · show ${fmtInt(Math.min(PAGE, r.length - n))} more`;
  }

  function attendeeRow(e, span) {
    const list = attendeeFilter ? e.attendees.filter(p => attendeeFilter(p, e.day)) : e.attendees;
    return el("tr", { class: "detail" }, el("td", { colspan: span },
      el("p", { class: "hint", text: `${e.id} at ${loc(e.loc)} on ${fmtISO(e.day)}: ${list.length} check-in${list.length === 1 ? "" : "s"}${attendeeFilter ? " matching the filters" : ""}` }),
      el("div", { class: "attendees" }, list.map(p => el("span", { class: "attendee" },
        el("span", { class: "mono", text: db.pId[p] }), ` ${unitName(p)} · ${db.roles[db.pRole[p]]}`)))));
  }

  function download() {
    const tab = state.tab, cols = COLS[tab];
    downloadCSV(`evidence-${tab}-${fmtISO(state.range[0])}_to_${fmtISO(state.range[1] - 1)}.csv`,
      cols.map(([h]) => h), rows[tab].map(row => cols.map(([, , csv]) => csv(row))));
  }

  // only these keys change which rows are listed; anything else (map slider, tree snapshot,
  // network level, ...) leaves the list and its "show more" paging alone
  const ROW_KEYS = ["range", "account", "topic", "org", "project", "projectFellow", "country", "tier",
    "selection", "search", "tripDate", "shipDate"];
  subscribe(changed => {
    if ((changed.has("search") && !ownSearch) || changed.has("resetSeq")) {
      applySearch.cancel(); // changed elsewhere (e.g. Reset): drop any search still pending
      search.value = state.search;
    }
    const rowsChanged = ROW_KEYS.some(k => changed.has(k));
    if (rowsChanged) compute();
    if (rowsChanged || changed.has("tab")) shown = PAGE;
    if (rowsChanged || changed.has("tab") || changed.has("topic")) {
      renderHeader();
      renderTable();
    }
  });
  compute();
  renderHeader();
  renderTable();
}
