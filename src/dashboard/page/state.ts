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
export const theme = signal(document.documentElement.dataset.theme);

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

// The sidebar stops the page behind it from scrolling.
effect(() => {
  document.body.style.overflow = sidebarOpen.value ? "hidden" : "";
});

addEventListener("hashchange", () => {
  filters.value = parseHash(base, location.hash);
});

matchMedia("(prefers-color-scheme: light)").addEventListener("change", (e) => {
  let saved = null;

  try {
    saved = localStorage.getItem("claude-cost-theme");
  } catch {
    // ignore
  }

  if (!saved) {
    theme.value = e.matches ? "light" : "dark";
    document.documentElement.dataset.theme = theme.value;
  }
});
