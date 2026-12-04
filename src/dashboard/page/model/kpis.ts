import { byDay, groupSum, matcher, sumOf } from "./aggregate.ts";
import { coversDayStart } from "./calendar.ts";
import { dayParts, daysInMonth, fmtMD, fmtSpan } from "./dates.ts";
import type { Dashboard } from "./dashboard.ts";
import { count, usd } from "./format.ts";
import { previousBounds } from "./range.ts";

export interface KpiCell {
  label: string;
  value: string;
  // The direction mark before the value of a change tile.
  arrow?: "▲" | "▼";
  sub: string;
  big?: boolean;
  dim?: boolean;
}

function kpi(
  label: string,
  value: string,
  sub: string,
  { big = false, dim = false, arrow }: { big?: boolean; dim?: boolean; arrow?: KpiCell["arrow"] } = {},
): KpiCell {
  return { label, value, ...(arrow && { arrow }), sub, ...(big && { big }), ...(dim && { dim }) };
}

// The summary tiles for the current range and filters. Call computeView first.
export function kpiCells(dash: Dashboard): KpiCell[] {
  const { data, F, state, view, generated, cal } = dash;
  const pass = matcher(dash);
  const n = view.hi - view.lo + 1;
  const perDay = groupSum(dash, pass, byDay(dash), dash.n.days);
  const total = sumOf(dash, pass);
  const cells: KpiCell[] = [];

  cells.push(
    kpi("Spent", usd(total), n > 0 ? fmtSpan(data.days[view.lo], data.days[view.hi]) : "No days with usage", {
      big: true,
    }),
  );

  // Change against the equal-length period before.
  const prev = previousBounds(dash);

  if (prev) {
    const before = sumOf(dash, matcher(dash, { range: false }), (i) =>
      F.day[i] >= prev.lo && F.day[i] <= prev.hi ? F.cost[i] : 0,
    );

    if (before > 0) {
      const rounded = Math.round(((total - before) / before) * 100);
      const text = rounded === 0 ? "0%" : `${rounded > 0 ? "+" : "-"}${count(Math.abs(rounded))}%`;
      const label = state.range === "month" ? "vs previous month" : `vs previous ${state.range}`;

      cells.push(
        kpi(label, text, usd(before), { dim: true, arrow: rounded === 0 ? undefined : rounded > 0 ? "▲" : "▼" }),
      );
    }
  }

  const active = perDay.reduce((c, v, d) => c + (d >= view.lo && d <= view.hi && v > 0 ? 1 : 0), 0);
  cells.push(kpi("Per active day", usd(active ? total / active : 0), `${active} of ${Math.max(n, 0)} days active`));

  // Project only when --since preserves the whole month to date; otherwise
  // show the peak day in the selected range.
  const month = generated.date.slice(0, 7);
  const monthStart = `${month}-01`;

  if (n > 0 && cal.dayMonthKey[view.hi] === month && coversDayStart(dash, monthStart)) {
    const base = matcher(dash, { range: false });
    const toDate = sumOf(
      dash,
      (i) => base(i) && cal.dayMonthKey[F.day[i]] === month && data.days[F.day[i]] <= generated.date,
    );
    const { y, m, d } = dayParts(generated.date);

    cells.push(kpi("Month-end pace", usd((toDate / d) * daysInMonth(y, m)), `Month to date ${usd(toDate)}`));
  } else {
    let best = -1;

    perDay.forEach((v, d) => {
      if (d >= view.lo && d <= view.hi && v > 0 && (best < 0 || v > perDay[best])) best = d;
    });

    cells.push(kpi("Busiest day", usd(best < 0 ? 0 : perDay[best]), best < 0 ? "No spend" : fmtMD(data.days[best])));
  }

  // Cache writes cost more than plain input, so caching can cost more than it
  // saves. Sums of rounded costs can miss by a fraction of a cent.
  const uncached = sumOf(dash, pass, (i) => F.uncachedCost[i]);
  const saved = uncached - total;
  const share = uncached > 0 ? Math.round((Math.abs(saved) / uncached) * 100) : 0;

  cells.push(
    saved > -0.005
      ? kpi("Caching saved", usd(Math.max(saved, 0)), `${share}% off the uncached price`)
      : kpi("Caching cost", usd(-saved), `${share}% over the uncached price`),
  );

  return cells;
}
