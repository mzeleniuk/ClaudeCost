import { useRef } from "preact/hooks";

import { arraySum, groupSum, matcher, messagesOf, tabulate } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { fmtMD } from "../model/dates.ts";
import { plural, usd } from "../model/format.ts";
import { dash } from "../state.ts";
import { ChartHost } from "./ChartHost.tsx";
import { ColumnChart, type ColumnChartProps } from "./ColumnChart.tsx";
import { Empty, emptyText } from "./Empty.tsx";
import { Legend } from "./Legend.tsx";
import { useWidth } from "./useWidth.ts";

// What the section shows: the caption, the legend and the chart. There is no chart when the range is empty.
function agentsChart(dash: Dashboard): {
  caption: string;
  legend: { color: string; label: string }[];
  label?: string;
  chart?: Omit<ColumnChartProps, "host" | "width">;
} {
  const { F, view, cal } = dash;
  const { weekKeys, dayWeek } = cal;
  const pass = matcher(dash);
  const { lo, hi } = view;
  const nWeeks = weekKeys.length;
  const bySubagent = (i: number) => (F.subagent[i] ? 1 : 0);
  const byWeek = (i: number) => dayWeek[F.day[i]];
  const grid = tabulate(dash, pass, nWeeks, 2, byWeek, bySubagent);
  const messages = groupSum(dash, pass, byWeek, nWeeks, messagesOf(dash));
  const total = arraySum(grid);

  if (hi < lo || !(total > 0)) return { caption: "", legend: [] };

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

  return {
    caption: `Subagents are ${Math.round((subTotal / total) * 100)}% of spend`,
    legend: segs,
    label: `Stacked bar chart of weekly spend, main agent against subagents. Subagents are ${Math.round((subTotal / total) * 100)}% of ${usd(total)}.`,
    chart: {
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
    },
  };
}

export function Agents() {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const { caption, legend, label, chart } = agentsChart(dash.value);

  return (
    <section class="sec" aria-labelledby="h-agents">
      <div class="sec-head">
        <h2 id="h-agents">Main agent versus subagents</h2>

        <span class="caption" id="cap-agents">
          {caption}
        </span>
      </div>

      <Legend id="legend-agents" items={legend} />

      <ChartHost id="chart-agents" label={label} hostRef={host}>
        {chart ? (
          <ColumnChart host={host.current} width={width} {...chart} />
        ) : (
          <Empty height={180} text={emptyText(dash.value)} />
        )}
      </ChartHost>
    </section>
  );
}
