/* 4.6 Organization tree: consortium -> institute -> unit as an indented, collapsible
   tree (d3.hierarchy), with aligned columns of people and project affiliation.
   Project columns count DISTINCT people whose membership is active on the snapshot
   date. People can be on several projects, so "Any project" counts each person once
   and is not the sum of the project columns.
   Clicking a name sets the shared Organization filter (every view narrows to that
   branch); clicking a project number also sets the Project filter. */
import { state, setState, subscribe } from "./state.js";
import { projectSnapshot } from "./query.js";
import { el, fmtInt, fmtISO, fmtDay, isoToDay, clamp, onActivate, howTo, NDAYS } from "./util.js";

const ROW = 26, HEAD = 40, INDENT = 18;

export function initTree(db, card) {
  // ---------- hierarchy with a display-only root
  const build = org => ({ id: org.id, org, children: (db.children.get(org.id) || []).map(build) });
  const root = d3.hierarchy({ id: "", org: null, children: db.consortia.map(build) });
  const people = new Uint32Array(db.units.length), service = new Uint32Array(db.units.length);
  for (let i = 0; i < db.nPeople; i++) (db.pSvc[i] ? service : people)[db.pUnit[i]]++;
  root.each(n => { n.units = n.leaves().map(l => db.unitIndex.get(l.data.id)); });
  const byId = new Map(root.descendants().map(n => [n.data.id, n]));
  const expanded = new Set(["", ...db.consortia.map(c => c.id)]);
  const nameOf = n => {
    const o = n.data.org;
    if (!o) return "All consortia";
    return o.level === "unit" ? o.name.replace(db.orgById.get(o.parent_id).name + " ", "") : o.name;
  };
  const sumUnits = (arr, n) => n.units.reduce((s, u) => s + arr[u], 0);

  // ---------- controls
  const snapInput = el("input", { type: "date", min: "2025-01-01", max: "2025-12-31", "aria-label": "Snapshot date" });
  snapInput.addEventListener("change", () => { if (snapInput.value) setState({ snapshot: clamp(isoToDay(snapInput.value), 0, NDAYS - 1) }); });
  const presets = el("div", { class: "chips" },
    [["1 Jan", 0], ["1 Jul", 181], ["31 Dec", 364]].map(([t, d]) => el("button", {
      type: "button", class: "chip", "data-day": d, text: t, onclick: () => setState({ snapshot: d }),
    })),
    el("button", { type: "button", class: "chip", text: "End of selected dates", onclick: () => setState({ snapshot: state.range[1] - 1 }) }));
  const expandAll = el("button", { type: "button", class: "btn btn-small", text: "Expand all", onclick: () => {
    root.each(n => { if (n.children) expanded.add(n.data.id); }); render();
  } });
  const collapse = el("button", { type: "button", class: "btn btn-small", text: "Collapse", onclick: () => {
    expanded.clear(); expanded.add(""); db.consortia.forEach(c => expanded.add(c.id)); render();
  } });
  const svgWrap = el("div", { class: "tree-wrap" });
  const tip = el("div", { class: "tooltip", hidden: true });
  svgWrap.append(tip);
  const note = el("div", { class: "map-legend" });
  card.append(
    el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Organization tree" }),
        el("p", { class: "card-sub", text: "Consortium → institute → unit · click a name to filter every view to that branch" })),
      el("div", { class: "card-tools" }, expandAll, collapse)),
    el("div", { class: "snap-row" }, el("label", { class: "inline-field" }, el("span", { text: "Project members active on" }), snapInput), presets),
    svgWrap, note);
  const svg = d3.select(svgWrap).insert("svg", ":first-child").attr("role", "tree").attr("aria-label", "Organization tree");
  const gLinks = svg.append("g").attr("class", "tree-links");
  const gRows = svg.append("g");
  const gHead = svg.append("g").attr("class", "tree-head");

  let snap, width = 0, refocus = null;
  const compute = () => { snap = projectSnapshot(db, state.snapshot); };

  function visible() {
    const out = [];
    (function walk(n) {
      out.push(n);
      if (n.children && expanded.has(n.data.id)) n.children.forEach(walk);
    })(root);
    return out;
  }

  function render() {
    width = svgWrap.clientWidth || 520;
    const rows = visible();
    const nCols = 2 + db.projects.length;
    const colW = clamp(Math.floor((width - 320) / nCols), 44, 110);
    const treeW = width - nCols * colW;
    const right = k => treeW + (k + 1) * colW - 6;
    const y = i => HEAD + i * ROW;
    svg.attr("width", width).attr("height", HEAD + rows.length * ROW + 4);

    // values per visible node
    for (const n of rows) {
      n.v = { people: sumUnits(people, n), service: sumUnits(service, n),
        proj: snap.perProject.map(a => sumUnits(a, n)), any: sumUnits(snap.union, n) };
    }
    // bar scale per depth, shared by the project and "any" columns
    const maxAt = d3.rollup(rows, v => d3.max(v, n => Math.max(n.v.any, ...n.v.proj)) || 1, n => n.depth);
    const barW = colW - 10;

    // header
    const heads = ["People", ...db.projects.map(p => p.id), "Any"];
    gHead.selectAll("*").remove();
    gHead.append("text").attr("class", "tree-col").attr("x", 4).attr("y", HEAD - 12).text("Organization");
    heads.forEach((h, k) => {
      const p = k - 1, isProj = p >= 0 && p < db.projects.length;
      const t = gHead.append("text").attr("class", "tree-col").attr("x", right(k)).attr("y", HEAD - 12)
        .attr("text-anchor", "end").text(h).classed("on", isProj && state.project === p);
      if (isProj) {
        t.classed("clickable", true).append("title").text(`${db.projects[p].name}: click to filter to its members`);
        t.on("click", () => setState({ project: state.project === p ? -1 : p }));
      }
      if (k === heads.length - 1) t.append("title").text("People on any project, each counted once");
    });
    gHead.append("line").attr("x1", 0).attr("x2", width).attr("y1", HEAD - 4).attr("y2", HEAD - 4).attr("class", "baseline");

    // elbow links between parent and child rows
    const index = new Map(rows.map((n, i) => [n.data.id, i]));
    gLinks.selectAll("path").data(rows.filter(n => n.parent), n => n.data.id).join("path")
      .transition().duration(200)
      .attr("d", n => {
        const pi = index.get(n.parent.data.id), ci = index.get(n.data.id);
        const px = n.parent.depth * INDENT + 9, cx = n.depth * INDENT + 4;
        return `M${px},${y(pi) + ROW - 5}V${y(ci) + ROW / 2}H${cx}`;
      });

    // rows (keyed, so opening a branch slides the rows below it)
    const g = gRows.selectAll("g.row").data(rows, n => n.data.id).join(
      enter => enter.append("g").attr("class", "row").attr("transform", (n, i) => `translate(0,${y(i)})`).style("opacity", 0),
      update => update,
      exit => exit.transition().duration(150).style("opacity", 0).remove());
    g.transition().duration(220).attr("transform", (n, i) => `translate(0,${y(i)})`).style("opacity", 1);

    g.each(function (n) {
      const row = d3.select(this);
      row.selectAll("*").remove();
      const id = n.data.id, level = n.data.org ? n.data.org.level : "root";
      const selected = id ? state.org === id : !state.org;
      row.attr("aria-selected", selected).attr("role", "treeitem");
      row.append("rect").attr("class", "row-bg").classed("on", selected)
        .attr("width", width).attr("height", ROW - 2).attr("rx", 4)
        .on("click", () => setState({ org: state.org === id ? "" : id }));
      if (n.children) {
        const open = expanded.has(id);
        const flip = ev => { ev.stopPropagation(); refocus = { id, cls: "toggle" }; open ? expanded.delete(id) : expanded.add(id); render(); };
        row.append("text").attr("class", "toggle").attr("x", n.depth * INDENT + 2).attr("y", 17)
          .text(open ? "▾" : "▸").attr("tabindex", 0).attr("role", "button")
          .attr("aria-label", `${open ? "Collapse" : "Expand"} ${nameOf(n)}`).attr("aria-expanded", open)
          .on("click", flip).on("keydown", onActivate(flip));
      }
      const pick = () => { refocus = { id, cls: "tree-name" }; setState({ org: state.org === id ? "" : id }); };
      row.append("text").attr("class", `tree-name ${level}`).attr("x", n.depth * INDENT + 16).attr("y", 17)
        .text(nameOf(n)).attr("tabindex", 0).attr("role", "button")
        .on("click", pick)
        .on("keydown", onActivate(pick));

      const vals = [n.v.people, ...n.v.proj, n.v.any];
      vals.forEach((v, k) => {
        const p = k - 1, isProj = p >= 0 && p < db.projects.length, isAny = k === vals.length - 1;
        if (isProj || isAny) {
          row.append("rect").attr("class", "tree-bar").attr("x", right(k) - barW * (v / maxAt.get(n.depth)))
            .attr("y", 5).attr("width", barW * (v / maxAt.get(n.depth))).attr("height", ROW - 12).attr("rx", 2);
        }
        const t = row.append("text").attr("class", `tree-num${isAny ? " any" : ""}`).attr("x", right(k)).attr("y", 17)
          .attr("text-anchor", "end").text(fmtInt(v)).classed("on", isProj && state.project === p);
        if (isProj) {
          t.classed("clickable", true).on("click", () => {
            const same = state.project === p && state.org === id;
            setState({ org: same ? "" : id, project: same ? -1 : p });
          });
        }
      });
      row.on("pointermove", ev => showTip(ev, n)).on("pointerleave", () => { tip.hidden = true; });
    });

    // rows are redrawn, so give keyboard focus back to the control that was used
    if (refocus) {
      const { id, cls } = refocus;
      refocus = null;
      gRows.selectAll("g.row").filter(n => n.data.id === id).select(`.${cls}`).node()?.focus();
    }

    // once a branch is chosen, offer the linked views it now filters
    const next = state.org ? el("div", { class: "next-steps" },
      el("span", { text: `Every view is now filtered to ${db.orgById.get(state.org).name}${state.project >= 0 ? ` · ${db.projects[state.project].name} members` : ""}:` }),
      el("button", { type: "button", class: "btn btn-small", text: "See its links in the Network", onclick: () => setState({ view: "network" }) }),
      el("button", { type: "button", class: "btn btn-small", text: "Its people's trips on the Map", onclick: () => setState({ view: "map" }) }),
      el("button", { type: "button", class: "btn btn-small", text: "Its messages ↓", onclick: () => {
        setState({ tab: "messages" });
        document.getElementById("evidence").scrollIntoView({ behavior: "smooth", block: "start" });
      } })) : null;
    note.replaceChildren(...[
      next,
      el("p", {}, el("strong", { text: `Project columns = distinct people with an active membership on ${fmtDay(state.snapshot)}.` }),
        " Click a name to filter every view to that branch, or a project number for that project's members in it."),
      howTo("tree",
        el("p", { class: "hint", text: "Any = people on any project, each counted once. A person on two projects appears in both project columns, so the project columns add up to more than Any." }),
        el("p", { class: "hint", text: "People = everyone whose unit is in the branch (service accounts excluded; each Operations unit also has one service account). Bars compare rows at the same level. Click a selected name or number again to clear it." })),
    ].filter(Boolean));
  }

  function showTip(ev, n) {
    const v = n.v;
    tip.replaceChildren(
      el("div", { class: "tip-title", text: `${n.data.org ? n.data.org.name : "All consortia"} · ${n.data.org ? n.data.org.level : "federation"}` }),
      el("div", { class: "tip-row" }, el("strong", { text: fmtInt(v.people) }), el("span", { text: `people${v.service ? ` (+${v.service} service account${v.service > 1 ? "s" : ""})` : ""}` })),
      ...db.projects.map((p, k) => el("div", { class: "tip-row" }, el("strong", { text: fmtInt(v.proj[k]) }), el("span", { text: `${p.id} ${p.name}` }))),
      el("div", { class: "tip-row" }, el("strong", { text: fmtInt(v.any) }), el("span", { text: `on any project, ${fmtDay(state.snapshot)}` })));
    tip.hidden = false;
    const [px, py] = d3.pointer(ev, svgWrap);
    const tw = tip.offsetWidth;
    tip.style.left = `${px + 14 + tw > width ? px - tw - 14 : px + 14}px`;
    tip.style.top = `${py + 14}px`;
  }

  function syncControls() {
    snapInput.value = fmtISO(state.snapshot);
    for (const c of presets.children) c.classList.toggle("on", c.dataset.day !== undefined && +c.dataset.day === state.snapshot);
  }

  // open the branch of an organization chosen elsewhere (e.g. the sidebar)
  function reveal(id) {
    let n = byId.get(id);
    if (!n) return;
    if (n.children) expanded.add(id);
    while ((n = n.parent)) expanded.add(n.data.id);
  }

  subscribe(changed => {
    if (changed.has("snapshot")) compute();
    if (changed.has("org") && state.org) reveal(state.org);
    if (["snapshot", "org", "project"].some(k => changed.has(k))) {
      syncControls();
      render();
    }
  });
  compute();
  syncControls();
  render();
  new ResizeObserver(() => { if (Math.abs(svgWrap.clientWidth - width) > 4) render(); }).observe(svgWrap);
}
