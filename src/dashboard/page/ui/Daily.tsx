import { useRef } from "preact/hooks";

import { arraySum, byDay, byModel, groupSum, matcher, messagesOf, tabulate } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { MONTHS, WEEKDAYS, dayParts, fmtMD, fmtWeekdayMD } from "../model/dates.ts";
import { usd } from "../model/format.ts";
import { dash } from "../state.ts";
import { ChartHost } from "./ChartHost.tsx";
import { ColumnChart, type ColumnChartProps, modelSegments, modelTip } from "./ColumnChart.tsx";
import { Empty, emptyText } from "./Empty.tsx";
import { Legend } from "./Legend.tsx";
import { useWidth } from "./useWidth.ts";

// What the section shows for the range: the caption, the legend and the chart. There is no chart when the range is empty.
function dailyChart(dash: Dashboard): {
  caption: string;
  legend: { color: string; label: string }[];
  label?: string;
  chart?: Omit<ColumnChartProps, "host" | "width">;
} {
  const { data, view, cal } = dash;
  const { dayWeekday } = cal;
  const modelSegs = modelSegments(dash);
  const pass = matcher(dash);
  const { lo, hi } = view;
  const { days: NDAYS, models: NMODELS } = dash.n;
  const grid = tabulate(dash, pass, NDAYS, NMODELS, byDay(dash), byModel(dash));
  const messages = groupSum(dash, pass, byDay(dash), NDAYS, messagesOf(dash));
  const totals = groupSum(dash, matcher(dash, { range: false }), byDay(dash), NDAYS);
  const n = hi - lo + 1;

  const cols = Array.from({ length: Math.max(n, 0) }, (_, i) => {
    const values = Array.from({ length: NMODELS }, (_, m) => grid[(lo + i) * NMODELS + m]);
    return { values, total: arraySum(values) };
  });

  const spent = arraySum(cols.map((c) => c.total));

  if (!(spent > 0)) return { caption: "", legend: [] };

  let best = 0;

  cols.forEach((c, i) => {
    if (c.total > cols[best].total) best = i;
  });

  const used = modelSegs.filter((_, m) => cols.some((c) => c.values[m] > 0));

  // 7-day trailing average, using days before the range when they exist.
  const line = cols.map((_, i) => {
    const from = Math.max(0, lo + i - 6);
    return arraySum(Array.from(totals.subarray(from, lo + i + 1))) / (lo + i - from + 1);
  });

  const monthStarts = Array.from({ length: n }, (_, i) => i).filter((i) => dayParts(data.days[lo + i]).d === 1);
  const multiYear = dayParts(data.days[lo]).y !== dayParts(data.days[hi]).y;

  const xLabel: (i: number, slot: number) => string | null = (i, slot): string | null => {
    const s = data.days[lo + i];
    const { m, d, y } = dayParts(s);

    if (n <= 10) return d === 1 ? `${MONTHS[m - 1]} 1` : `${WEEKDAYS[dayWeekday[lo + i]]} ${d}`;
    if (n <= 35) return d === 1 ? `${MONTHS[m - 1]} 1` : slot >= 16 || d % 2 === 1 ? String(d) : null;
    const name = multiYear && (m === 1 || i === 0) ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];

    if (d === 1) return name;
    // Label the partial first month only when there is room before the next one.
    return i === 0 && (monthStarts[0] ?? n) * slot >= 56 ? name : null;
  };

  return {
    caption: `Most expensive day ${fmtMD(data.days[lo + best])}, ${usd(cols[best].total)}`,
    legend: used,
    label: `Stacked bar chart of daily spend from ${fmtMD(data.days[lo])} to ${fmtMD(data.days[hi])}. Total ${usd(spent)}. Peak ${usd(cols[best].total)} on ${fmtMD(data.days[lo + best])}.`,
    chart: {
      height: 260,
      segs: modelSegs,
      cols,
      line,
      xLabel,
      labelAnchor: n > 35 ? "start" : "middle",
      tooltip: (i) => modelTip(fmtWeekdayMD(data.days[lo + i]), cols[i].values, modelSegs, messages[lo + i]),
    },
  };
}

export function Daily() {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const { caption, legend, label, chart } = dailyChart(dash.value);

  return (
    <section class="sec" aria-labelledby="h-daily">
      <div class="sec-head">
        <h2 id="h-daily">Daily spend</h2>

        <span class="caption" id="cap-daily">
          {caption}
        </span>
      </div>

      <Legend id="legend-daily" items={legend} />

      <ChartHost id="chart-daily" label={label} hostRef={host}>
        {chart ? (
          <ColumnChart host={host.current} width={width} {...chart} />
        ) : (
          <Empty height={260} text={emptyText(dash.value)} />
        )}
      </ChartHost>
    </section>
  );
}
