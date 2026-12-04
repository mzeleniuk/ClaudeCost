import { dayParts, pad } from "./dates.ts";
import { coversDayStart } from "./calendar.ts";
import type { Dashboard } from "./dashboard.ts";

export type RangeId = "7d" | "30d" | "90d" | "month" | "all";

export const RANGES = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "month", label: "Month", days: 0 },
  { id: "all", label: "All", days: 0 },
] as { id: RangeId; label: string; days: number }[];

export const isRangeId = (v: unknown): v is RangeId => RANGES.some((r) => r.id === v);

export function rangeBounds(dash: Dashboard, range: RangeId) {
  const { data, generated, cal } = dash;

  if (range === "all") return { lo: 0, hi: dash.n.days - 1 };

  // The collector can retain usage dated tomorrow when a transcript's clock
  // is ahead. Recent ranges and their comparisons end on the generation day.
  const hi = data.days.findLastIndex((day) => day <= generated.date);

  if (range === "month") {
    const first = cal.dayMonthKey.indexOf(generated.date.slice(0, 7));
    return { lo: first < 0 ? dash.n.days : first, hi };
  }

  const n = RANGES.find((r) => r.id === range)?.days ?? 0;
  return { lo: Math.max(0, hi - n + 1), hi };
}

export function computeView(dash: Dashboard) {
  Object.assign(dash.view, rangeBounds(dash, dash.state.range));
}

/**
 * The range the page opens on, and the one a link leaves out. A recent range
 * has a "vs previous" tile and all history does not, so the page opens on 30
 * days. With no usage in them it opens on all history, not on an empty page.
 */
export function pickDefaultRange(dash: Dashboard): RangeId {
  const { lo, hi } = rangeBounds(dash, "30d");
  return dash.F.day.some((day) => day >= lo && day <= hi) ? "30d" : "all";
}

// The equal-length period before the range, or null when not comparable.
export function previousBounds(dash: Dashboard) {
  const { data, state, view, cal } = dash;
  const n = view.hi - view.lo + 1;
  if (state.range === "all" || n <= 0) return null;

  let lo = view.lo - n;
  let hi = view.lo - 1;

  if (state.range === "month") {
    const { y, m } = dayParts(data.days[view.lo]);
    const prevStart = cal.dayIndex.get(m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`);

    if (prevStart === undefined) return null;

    lo = prevStart;
    hi = Math.min(prevStart + n - 1, view.lo - 1);
  }

  if (lo < 0 || !coversDayStart(dash, data.days[lo])) return null;
  return { lo, hi };
}
