import { arraySum, byModel, groupSum, matcher, messagesOf, tabulate } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { MONTHS, MONTHS_LONG, fmtMDY } from "../model/dates.ts";
import { usd } from "../model/format.ts";
import { drawEmpty, mount } from "./chartHost.ts";
import { columnChart, modelSegments, modelTip } from "./columnChart.ts";
import { byId } from "./dom.ts";

export function renderMonthly(dash: Dashboard) {
  const { F, capturedFrom, cal } = dash;
  const { monthKeys, dayMonth } = cal;
  const { models: NMODELS } = dash.n;
  const modelSegs = modelSegments(dash);
  const host = byId("chart-monthly");
  const pass = matcher(dash, { range: false });
  const nMonths = monthKeys.length;
  const grid = tabulate(dash, pass, nMonths, NMODELS, (i) => dayMonth[F.day[i]], byModel(dash));
  const messages = groupSum(dash, pass, (i) => dayMonth[F.day[i]], nMonths, messagesOf(dash));

  const cols = monthKeys.map((_, k) => {
    const values = Array.from({ length: NMODELS }, (_, m) => grid[k * NMODELS + m]);
    return { values, total: arraySum(values) };
  });

  const spent = arraySum(cols.map((c) => c.total));
  byId("cap-monthly").textContent = capturedFrom ? `Since ${fmtMDY(capturedFrom.date)}` : "All history";

  if (!(spent > 0)) {
    drawEmpty(dash, host, 200);
    return;
  }

  const multiYear = new Set(monthKeys.map((k) => k.slice(0, 4))).size > 1;

  const monthName = (k: number) => {
    const [y, m] = monthKeys[k].split("-").map(Number);
    return {
      short: multiYear && (m === 1 || k === 0) ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1],
      long: `${MONTHS_LONG[m - 1]} ${y}`,
    };
  };

  mount(host, () =>
    columnChart({
      host,
      height: 200,
      segs: modelSegs,
      cols,
      totals: true,
      xLabel: (k) => monthName(k).short,
      tooltip: (k) => modelTip(monthName(k).long, cols[k].values, modelSegs, messages[k]),
      aria: `Stacked bar chart of spend per month, ${nMonths} months, ${usd(spent)} in total.`,
    }),
  );
}
