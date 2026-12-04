import { arraySum, groupSum, matcher, messagesOf, tabulate } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { fmtMD } from "../model/dates.ts";
import { plural, usd } from "../model/format.ts";
import { drawEmpty, mount, renderLegend } from "./chartHost.ts";
import { columnChart } from "./columnChart.ts";
import { byId } from "./dom.ts";

export function renderAgents(dash: Dashboard) {
  const { F, view, cal } = dash;
  const { weekKeys, dayWeek } = cal;
  const host = byId("chart-agents");
  const pass = matcher(dash);
  const { lo, hi } = view;
  const nWeeks = weekKeys.length;
  const bySubagent = (i: number) => (F.subagent[i] ? 1 : 0);
  const byWeek = (i: number) => dayWeek[F.day[i]];
  const grid = tabulate(dash, pass, nWeeks, 2, byWeek, bySubagent);
  const messages = groupSum(dash, pass, byWeek, nWeeks, messagesOf(dash));
  const total = arraySum(grid);

  if (hi < lo || !(total > 0)) {
    byId("cap-agents").textContent = "";
    renderLegend(byId("legend-agents"), []);
    drawEmpty(dash, host, 180);

    return;
  }

  const week0 = dayWeek[lo];
  const weeks = dayWeek[hi] - week0 + 1;
  const cols = Array.from({ length: weeks }, (_, k) => {
    const values = [grid[(week0 + k) * 2], grid[(week0 + k) * 2 + 1]];
    return { values, total: values[0] + values[1] };
  });
  const segs = [
    { label: "Main agent", color: "var(--fg-3)" },
    { label: "Subagents", color: "var(--accent)" },
  ];
  const subTotal = arraySum(cols.map((c) => c.values[1]));

  byId("cap-agents").textContent = `Subagents are ${Math.round((subTotal / total) * 100)}% of spend`;
  renderLegend(byId("legend-agents"), segs);

  mount(host, () =>
    columnChart({
      host,
      height: 180,
      segs,
      cols,
      xLabel: (k) => fmtMD(weekKeys[week0 + k]),
      tooltip: (k) => ({
        title: `Week of ${fmtMD(weekKeys[week0 + k])}`,
        total: usd(cols[k].total),
        rows: segs.map((s, j) => ({
          color: s.color,
          name: s.label,
          value: usd(cols[k].values[j]),
        })),
        foot: plural(messages[week0 + k], "message"),
      }),
      aria: `Stacked bar chart of weekly spend, main agent against subagents. Subagents are ${Math.round((subTotal / total) * 100)}% of ${usd(total)}.`,
    }),
  );
}
