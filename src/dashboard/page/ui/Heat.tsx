import type { ComponentChild } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import { arraySum, byDay, groupSum, matcher, messagesOf, tabulate } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { MONTHS, WEEKDAYS, WEEKDAYS_PLURAL, dayParts, fmtWeekdayMD, pad } from "../model/dates.ts";
import { plural, usd } from "../model/format.ts";
import { HEAT_GAP, HEAT_LABEL_W, calendarCell, clamp, heatFill, heatLevels } from "../model/scales.ts";
import { dash } from "../state.ts";
import { ChartHost } from "./ChartHost.tsx";
import { Empty, emptyText } from "./Empty.tsx";
import { textWidth } from "./textWidth.ts";
import { cellTooltip } from "./tooltip.tsx";
import { useWidth } from "./useWidth.ts";

// What the section shows: the caption, the spend, and the two heat maps. There are no maps when the range is empty.
// The hour map takes its cell height from the calendar, so it draws from both widths.
function heatCharts(dash: Dashboard): {
  caption: string;
  spent: number;
  days?: { label: string; draw: (calWidth: number) => ComponentChild };
  hours?: { label: string; draw: (calWidth: number, hourWidth: number) => ComponentChild };
} {
  const { data, F, view, cal } = dash;
  const { dayWeek, dayWeekday } = cal;
  const pass = matcher(dash);
  const { lo, hi } = view;
  const perDay = groupSum(dash, pass, byDay(dash), dash.n.days);
  const spent = hi >= lo ? arraySum(Array.from(perDay.subarray(lo, hi + 1))) : 0;

  if (!(spent > 0)) return { caption: "", spent };

  // Calendar: one column per week, Monday at the top.
  const msgsDay = groupSum(dash, pass, byDay(dash), dash.n.days, messagesOf(dash));
  const dayLevel = heatLevels(Array.from(perDay.subarray(lo, hi + 1)));
  const week0 = dayWeek[lo];
  const weeks = dayWeek[hi] - week0 + 1;

  const days = (calWidth: number) => {
    const s = calendarCell(calWidth, weeks);
    const pitch = s + HEAT_GAP;
    const top = 18;
    const width = HEAT_LABEL_W + weeks * pitch - HEAT_GAP;

    // Month labels sit over the week that holds the 1st, left to right without overlap.
    const months: ComponentChild[] = [];
    let lastEnd = -Infinity;

    for (let d = lo; d <= hi; d++) {
      const { m, d: dom } = dayParts(data.days[d]);
      const first = d === lo;
      if (dom !== 1 && !first) continue;

      const x = HEAT_LABEL_W + (dayWeek[d] - week0) * pitch;
      const nextStart = data.days.findIndex((s2, k) => k > d && s2.endsWith("-01"));

      if (first && dom !== 1 && nextStart >= 0 && dayWeek[nextStart] - dayWeek[d] < 3) continue;
      if (x < lastEnd + 6) continue;

      months.push(
        <text x={x} y={10}>
          {MONTHS[m - 1]}
        </text>,
      );

      lastEnd = x + textWidth(MONTHS[m - 1]);
    }

    const cells: ComponentChild[] = [];

    for (let d = lo; d <= hi; d++) {
      cells.push(
        <rect
          x={HEAT_LABEL_W + (dayWeek[d] - week0) * pitch}
          y={top + dayWeekday[d] * pitch}
          width={s}
          height={s}
          rx={2}
          fill={heatFill(dayLevel(perDay[d]))}
          data-i={d}
        />,
      );
    }

    const tip = cellTooltip((d) => ({
      title: fmtWeekdayMD(data.days[d]),
      total: usd(perDay[d]),
      foot: plural(msgsDay[d], "message"),
    }));

    return (
      <svg width={width} height={top + 7 * pitch - HEAT_GAP} {...tip}>
        {[0, 2, 4].map((row) => (
          <text key={row} x={0} y={top + row * pitch + s - 2}>
            {WEEKDAYS[row]}
          </text>
        ))}
        {months}
        {cells}
      </svg>
    );
  };

  // Hour of day by weekday.
  const hourOf = (i: number) => F.hour[i];
  const weekdayOfRow = (i: number) => dayWeekday[F.day[i]];
  const grid = tabulate(dash, pass, 7, 24, weekdayOfRow, hourOf);
  const gridMsgs = tabulate(dash, pass, 7, 24, weekdayOfRow, hourOf, messagesOf(dash));
  const hourLevel = heatLevels(grid);
  let peak = 0;

  grid.forEach((v, k) => {
    if (v > grid[peak]) peak = k;
  });

  const caption = `Busiest slot ${WEEKDAYS_PLURAL[Math.floor(peak / 24)]} around ${pad(peak % 24)}:00`;

  const hours = (calWidth: number, hourWidth: number) => {
    const s = calendarCell(calWidth, weeks);
    const cw = clamp(Math.floor((hourWidth - HEAT_LABEL_W + HEAT_GAP) / 24) - HEAT_GAP, 9, 30);

    const pitchX = cw + HEAT_GAP;
    const pitchY = s + HEAT_GAP;
    const top = 18;
    const tip = cellTooltip((k) => ({
      title: `${WEEKDAYS[Math.floor(k / 24)]} ${pad(k % 24)}:00`,
      total: usd(grid[k]),
      foot: plural(gridMsgs[k], "message"),
    }));

    return (
      <svg width={HEAT_LABEL_W + 24 * pitchX - HEAT_GAP} height={top + 7 * pitchY - HEAT_GAP} {...tip}>
        {[0, 2, 4].map((row) => (
          <text key={row} x={0} y={top + row * pitchY + s - 2}>
            {WEEKDAYS[row]}
          </text>
        ))}
        {[0, 6, 12, 18].map((hour) => (
          <text key={hour} x={HEAT_LABEL_W + hour * pitchX} y={10}>
            {String(hour)}
          </text>
        ))}
        {Array.from(grid, (v, k) => (
          <rect
            key={k}
            x={HEAT_LABEL_W + (k % 24) * pitchX}
            y={top + Math.floor(k / 24) * pitchY}
            width={cw}
            height={s}
            rx={2}
            fill={heatFill(hourLevel(v))}
            data-i={k}
          />
        ))}
      </svg>
    );
  };

  return {
    caption,
    spent,
    days: {
      label: `Calendar heat map of daily spend, ${weeks} weeks, ${usd(spent)} in total.`,
      draw: days,
    },
    hours: {
      label: `Heat map of spend by hour and weekday. ${caption}.`,
      draw: hours,
    },
  };
}

function HeatLegend({ hidden }: { hidden: boolean }) {
  return (
    <div class="heat-legend" id="heat-legend" hidden={hidden}>
      <span>Less</span>
      {[0, 1, 2, 3, 4, 5].map((level) => (
        <i key={level} style={{ background: heatFill(level) }} />
      ))}
      <span>More</span>
    </div>
  );
}

export function Heat() {
  const calHost = useRef<HTMLDivElement>(null);
  const hourHost = useRef<HTMLDivElement>(null);
  const calWidth = useWidth(calHost);
  const hourWidth = useWidth(hourHost);
  const current = dash.value;
  const { caption, spent, days, hours } = heatCharts(current);
  const hasDays = days !== undefined;

  // The calendar scrolls to the latest week when it draws: on a filter change
  // or a change of its own width, but not when only the hour grid resizes.
  useLayoutEffect(() => {
    const el = calHost.current;
    if (hasDays && el) el.scrollTo({ left: el.scrollWidth });
  }, [current, calWidth, hasDays]);

  return (
    <section class="sec" aria-labelledby="h-when">
      <div class="sec-head">
        <h2 id="h-when">When you spend</h2>

        <span class="caption" id="cap-when">
          {caption}
        </span>
      </div>

      <div class="heat-grid">
        <div class="heat-panel">
          <div class="panel-label">By day</div>

          <ChartHost id="heat-days" class="chart heat-host" label={days?.label} hostRef={calHost}>
            {!days ? (
              <Empty height={130} text={emptyText(dash.value)} />
            ) : calWidth === null ? null : (
              days.draw(calWidth)
            )}
          </ChartHost>
        </div>

        <div class="heat-panel">
          <div class="panel-label">By hour and weekday</div>

          <ChartHost id="heat-hours" class="chart heat-host" label={hours?.label} hostRef={hourHost}>
            {!hours ? (
              <Empty height={130} text={emptyText(dash.value)} />
            ) : calWidth === null || hourWidth === null ? null : (
              hours.draw(calWidth, hourWidth)
            )}
          </ChartHost>
        </div>
      </div>

      <HeatLegend hidden={!(spent > 0)} />
    </section>
  );
}
