import { useRef } from "preact/hooks";

import { arraySum, byModel, groupSum, matcher, messagesOf, tabulate } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { MONTHS, MONTHS_LONG, fmtMDY } from "../model/dates.ts";
import { usd } from "../model/format.ts";
import { dash } from "../state.ts";
import { ChartHost } from "./ChartHost.tsx";
import { ColumnChart, type ColumnChartProps, modelSegments, modelTip } from "./ColumnChart.tsx";
import { Empty, emptyText } from "./Empty.tsx";
import { useWidth } from "./useWidth.ts";

// What the section shows: the caption and the chart. There is no chart when the range is empty.
function monthlyChart(dash: Dashboard): {
  caption: string;
  label?: string;
  chart?: Omit<ColumnChartProps, "host" | "width">;
} {
  const { F, capturedFrom, cal } = dash;
  const { monthKeys, dayMonth } = cal;
  const { models: NMODELS } = dash.n;
  const modelSegs = modelSegments(dash);
  const pass = matcher(dash, { range: false });
  const nMonths = monthKeys.length;
  const grid = tabulate(dash, pass, nMonths, NMODELS, (i) => dayMonth[F.day[i]], byModel(dash));
  const messages = groupSum(dash, pass, (i) => dayMonth[F.day[i]], nMonths, messagesOf(dash));

  const cols = monthKeys.map((_, k) => {
    const values = Array.from({ length: NMODELS }, (_, m) => grid[k * NMODELS + m]);
    return { values, total: arraySum(values) };
  });

  const spent = arraySum(cols.map((c) => c.total));
  const caption = capturedFrom ? `Since ${fmtMDY(capturedFrom.date)}` : "All history";

  if (!(spent > 0)) return { caption };

  const multiYear = new Set(monthKeys.map((k) => k.slice(0, 4))).size > 1;

  const monthName = (k: number) => {
    const [y, m] = monthKeys[k].split("-").map(Number);
    return {
      short: multiYear && (m === 1 || k === 0) ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1],
      long: `${MONTHS_LONG[m - 1]} ${y}`,
    };
  };

  return {
    caption,
    label: `Stacked bar chart of spend per month, ${nMonths} months, ${usd(spent)} in total.`,
    chart: {
      height: 200,
      segs: modelSegs,
      cols,
      totals: true,
      xLabel: (k) => monthName(k).short,
      tooltip: (k) => modelTip(monthName(k).long, cols[k].values, modelSegs, messages[k]),
    },
  };
}

export function Monthly() {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const { caption, label, chart } = monthlyChart(dash.value);

  return (
    <section class="sec" aria-labelledby="h-monthly">
      <div class="sec-head">
        <h2 id="h-monthly">Month by month</h2>

        <span class="caption" id="cap-monthly">
          {caption}
        </span>
      </div>

      <ChartHost id="chart-monthly" label={label} hostRef={host}>
        {chart ? (
          <ColumnChart host={host.current} width={width} {...chart} />
        ) : (
          <Empty height={200} text={emptyText(dash.value)} />
        )}
      </ChartHost>
    </section>
  );
}
