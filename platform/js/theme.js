/* Light / dark mode. "Auto" follows the operating system; Light and Dark override it.
   The choice is stored in localStorage and applied as <html data-theme="..."> (an inline
   script in index.html applies it before the page draws, so there is no flash).
   Views that draw colours in JavaScript (the network's ramp) listen for "gce:theme". */
import { el } from "./util.js";

const KEY = "gce-theme";
const media = window.matchMedia("(prefers-color-scheme: dark)");
const announce = () => document.dispatchEvent(new CustomEvent("gce:theme"));

export function getTheme() {
  try { return localStorage.getItem(KEY) || "auto"; } catch { return "auto"; }
}

export function isDark() {
  const t = getTheme();
  return t === "dark" || (t === "auto" && media.matches);
}

export function setTheme(theme) {
  try {
    if (theme === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch { /* private mode: still apply for this visit */ }
  if (theme === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  announce();
}

media.addEventListener("change", () => { if (getTheme() === "auto") announce(); });

export function initThemeToggle(container) {
  const box = el("div", { class: "segmented theme-toggle", role: "radiogroup", "aria-label": "Colour theme" },
    [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]].map(([v, t]) => el("button", {
      type: "button", role: "radio", "data-value": v, text: t, title: v === "auto" ? "Follow the system setting" : `${t} mode`,
      onclick: () => { setTheme(v); sync(); },
    })));
  const sync = () => { for (const b of box.children) b.setAttribute("aria-checked", b.dataset.value === getTheme()); };
  document.addEventListener("gce:theme", sync); // stay right if the theme is changed elsewhere
  sync();
  container.append(box);
}
