import type { Dashboard } from "../model/dashboard.ts";
import { formatHash } from "../model/hash.ts";
import { RANGES } from "../model/range.ts";
import { byId, fill, h, svg } from "./dom.ts";

const rangeTabs = byId("range-tabs");
const profileTabs = byId("profile-tabs");

let rangeButtons: HTMLButtonElement[] = [];
let profileButtons: HTMLButtonElement[] = [];

function tabButton(label: string, onClick: () => void) {
  const b = h("button", { class: "tab", text: label, attrs: { type: "button" } }) as HTMLButtonElement;
  b.addEventListener("click", onClick);

  return b;
}

export function writeHash(dash: Dashboard) {
  const hash = formatHash(dash, location.hash);

  try {
    history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
  } catch {
    location.hash = hash;
  }
}

export function setupTabs(dash: Dashboard, onChange: (fn: () => void) => void) {
  rangeButtons = RANGES.map((r) =>
    tabButton(r.label, () =>
      onChange(() => {
        dash.state.range = r.id;
      }),
    ),
  );

  fill(rangeTabs, rangeButtons);

  profileButtons = [
    tabButton("All profiles", () =>
      onChange(() => {
        dash.state.profile = -1;
      }),
    ),
    ...dash.data.profiles.map((p, i) =>
      tabButton(p.name, () =>
        onChange(() => {
          dash.state.profile = i;
        }),
      ),
    ),
  ];

  if (dash.n.profiles > 1) {
    fill(profileTabs, profileButtons);
    profileTabs.hidden = false;
    byId("profile-sep").hidden = false;
  }
}

export function syncTabs(dash: Dashboard) {
  const { state } = dash;

  RANGES.forEach((r, i) => rangeButtons[i].setAttribute("aria-pressed", String(r.id === state.range)));
  profileButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(i - 1 === state.profile)));
}

const themeToggle = byId("theme-toggle");

const ICON_SUN = () =>
  svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, [
    svg("circle", { cx: 8, cy: 8, r: 2.8 }),
    svg("path", {
      d: "M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1",
    }),
  ]);

const ICON_MOON = () =>
  svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, [
    svg("path", {
      d: "M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8z",
    }),
  ]);

export function syncTheme() {
  const light = document.documentElement.dataset.theme === "light";
  const next = light ? "dark" : "light";

  themeToggle.replaceChildren(light ? ICON_MOON() : ICON_SUN());
  themeToggle.setAttribute("aria-label", `Switch to ${next} theme`);
  themeToggle.title = `Switch to ${next} theme`;
}

themeToggle.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;

  try {
    localStorage.setItem("claude-cost-theme", next);
  } catch {
    // storage can be blocked on file://
  }

  syncTheme();
});

matchMedia("(prefers-color-scheme: light)").addEventListener("change", (e) => {
  let saved = null;

  try {
    saved = localStorage.getItem("claude-cost-theme");
  } catch {
    // ignore
  }

  if (!saved) {
    document.documentElement.dataset.theme = e.matches ? "light" : "dark";
    syncTheme();
  }
});
