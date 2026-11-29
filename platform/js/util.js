/* Shared helpers: UTC time conversion, number/date formatting, DOM building, CSV export.
   Every date in the platform is a "day index": 0 = 2025-01-01, 364 = 2025-12-31,
   365 = 2026-01-01 (the exclusive end of the observation window). */

export const T0 = Date.UTC(2025, 0, 1) / 1000; // window start, Unix seconds (UTC)
export const DAY = 86400;
export const NDAYS = 365;

export const dayToDate = d => new Date((T0 + d * DAY) * 1000);
export const dateToDay = date => Math.round((date.getTime() / 1000 - T0) / DAY);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** "2025-04-12" -> 101 */
export function isoToDay(s) {
  return (Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 1000 - T0) / DAY;
}

const fDay = d3.utcFormat("%-d %b %Y");
const fISO = d3.utcFormat("%Y-%m-%d");
const fTs = d3.utcFormat("%Y-%m-%d %H:%M:%S");
const fWeekday = d3.utcFormat("%a %-d %b %Y");
export const fmtDay = d => fDay(dayToDate(d));
export const fmtISO = d => fISO(dayToDate(d));
export const fmtWeekday = d => fWeekday(dayToDate(d));
export const fmtTs = sec => fTs(new Date(sec * 1000));
export const fmtInt = d3.format(",");
export const fmtRate = v => (Math.abs(v) >= 100 ? d3.format(",.0f") : d3.format(",.1f"))(v);
export const fmtChange = d3.format("+.1%");
export const msgId = n => "M" + String(n).padStart(6, "0");

/** [start, end) day range -> "1 Jan 2025 – 30 Jun 2025" (end shown inclusive). */
export function rangeLabel([a, b]) {
  return b - a === 1 ? fmtDay(a) : `${fmtDay(a)} – ${fmtDay(b - 1)}`;
}

export const TOPIC_LABELS = ["methods", "administration", "field operations", "repair passport"];

/** Small DOM builder. Text always goes in via textContent, never innerHTML. */
export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

/** Collapsible "How to read this" block for secondary explanations. Views redraw often,
 *  so whether each block is open is remembered by key. */
const howOpen = new Set();
export function howTo(key, ...children) {
  const d = el("details", { class: "howto", open: howOpen.has(key) }, el("summary", { text: "How to read this" }), ...children);
  d.addEventListener("toggle", () => (d.open ? howOpen.add(key) : howOpen.delete(key)));
  return d;
}

/** Keyboard handler for custom controls: Enter or Space activates (Space without scrolling). */
export const onActivate = handler => ev => {
  if (ev.key === "Enter" || ev.key === " ") {
    ev.preventDefault();
    handler(ev);
  }
};

/** Debounced function with .cancel() (used to drop a pending search when filters are reset). */
export function debounce(fn, ms) {
  let t;
  const run = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  run.cancel = () => clearTimeout(t);
  return run;
}

export function downloadCSV(filename, header, rows) {
  const esc = v => {
    let s = String(v ?? "");
    // a text cell starting with = + - @ would run as a formula in a spreadsheet: prefix it
    if (/^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [header, ...rows].map(r => r.map(esc).join(",")).join("\n") + "\n";
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = el("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
