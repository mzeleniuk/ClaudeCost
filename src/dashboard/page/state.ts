import { computed, effect, signal } from "@preact/signals";

import type { DashboardData } from "../../types.ts";
import { createDashboard, type Dashboard, type Filters, withFilters } from "./model/dashboard.ts";
import { formatHash, parseHash } from "./model/hash.ts";
import { resetTip } from "./ui/tooltip.tsx";

// The page reads everything through dash, which follows the filters.
export const base = createDashboard(
  JSON.parse(document.getElementById("claude-cost-data")?.textContent ?? "{}") as DashboardData,
);

export const filters = signal(parseHash(base, location.hash));
export const dash = computed(() => withFilters(base, filters.value));
export const sidebarOpen = signal(false);

export type Theme = "light" | "dark";

// The key the inline script in index.html reads before the first paint.
const THEME_KEY = "claude-cost-theme";

// The inline script has already set the attribute, from the link, the saved choice or the system setting.
export const theme = signal<Theme>(document.documentElement.dataset.theme === "light" ? "light" : "dark");

function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

// Set the theme and save it for the next visit.
export function chooseTheme(next: Theme) {
  theme.value = next;

  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // storage can be blocked on file://
  }
}

function writeHash(current: Dashboard) {
  const hash = formatHash(current, location.hash);

  try {
    history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
  } catch {
    location.hash = hash;
  }
}

// Set the filters and write them to the link, as one change. The hash is
// written here and never in an effect, so loading the page or following a
// link does not rewrite it.
export function change(next: (current: Filters) => Filters) {
  filters.value = next(filters.value);
  writeHash(dash.value);
}

// A change to the data under the tooltip hides and unpins it, before the sections draw again.
effect(() => {
  void dash.value;
  resetTip();
});

// The page follows the theme signal, so the attribute is written here and nowhere else.
effect(() => {
  document.documentElement.dataset.theme = theme.value;
});

// The sidebar stops the page behind it from scrolling.
effect(() => {
  document.body.style.overflow = sidebarOpen.value ? "hidden" : "";
});

addEventListener("hashchange", () => {
  filters.value = parseHash(base, location.hash);
});

matchMedia("(prefers-color-scheme: light)").addEventListener("change", (e) => {
  if (!savedTheme()) theme.value = e.matches ? "light" : "dark";
});
