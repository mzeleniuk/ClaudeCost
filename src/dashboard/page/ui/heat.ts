import { arraySum, byDay, groupSum, matcher, messagesOf, tabulate } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { MONTHS, WEEKDAYS, WEEKDAYS_PLURAL, dayParts, fmtWeekdayMD, pad } from "../model/dates.ts";
import { plural, usd } from "../model/format.ts";
import { HEAT_GAP, HEAT_LABEL_W, calendarCell, clamp, heatFill, heatLevels } from "../model/scales.ts";
import { drawEmpty, mount } from "./chartHost.ts";
import { byId, fill, h, svg, textWidth } from "./dom.ts";
import { cellTooltips } from "./tooltip.ts";

export function renderHeat(dash: Dashboard) {
  const { data, F, view, cal } = dash;
  const { dayWeek, dayWeekday } = cal;
  const pass = matcher(dash);
  const calHost = byId("heat-days");
  const hourHost = byId("heat-hours");
  const { lo, hi } = view;
  const perDay = groupSum(dash, pass, byDay(dash), dash.n.days);
  const spent = hi >= lo ? arraySum(Array.from(perDay.subarray(lo, hi + 1))) : 0;

  byId("heat-legend").hidden = !(spent > 0);

  if (!(spent > 0)) {
    byId("cap-when").textContent = "";
    drawEmpty(dash, calHost, 130);
    drawEmpty(dash, hourHost, 130);
    return;
  }

  // Calendar: one column per week, Monday at the top.
  const msgsDay = groupSum(dash, pass, byDay(dash), dash.n.days, messagesOf(dash));
  const dayLevel = heatLevels(Array.from(perDay.subarray(lo, hi + 1)));
  const week0 = dayWeek[lo];
  const weeks = dayWeek[hi] - week0 + 1;

  mount(calHost, () => {
    const s = calendarCell(calHost.clientWidth, weeks);
    const pitch = s + HEAT_GAP;
    const top = 18;
    const width = HEAT_LABEL_W + weeks * pitch - HEAT_GAP;
    const root = svg("svg", { width, height: top + 7 * pitch - HEAT_GAP });

    [0, 2, 4].forEach((row) => root.append(svg("text", { x: 0, y: top + row * pitch + s - 2 }, [WEEKDAYS[row]])));

    // Month labels sit over the week that holds the 1st, left to right without overlap.
    let lastEnd = -Infinity;

    for (let d = lo; d <= hi; d++) {
      const { m, d: dom } = dayParts(data.days[d]);
      const first = d === lo;
      if (dom !== 1 && !first) continue;

      const x = HEAT_LABEL_W + (dayWeek[d] - week0) * pitch;
      const nextStart = data.days.findIndex((s2, k) => k > d && s2.endsWith("-01"));

      if (first && dom !== 1 && nextStart >= 0 && dayWeek[nextStart] - dayWeek[d] < 3) continue;
      if (x < lastEnd + 6) continue;

      root.append(svg("text", { x, y: 10 }, [MONTHS[m - 1]]));
      lastEnd = x + textWidth(MONTHS[m - 1]);
    }

    for (let d = lo; d <= hi; d++) {
      root.append(
        svg("rect", {
          x: HEAT_LABEL_W + (dayWeek[d] - week0) * pitch,
          y: top + dayWeekday[d] * pitch,
          width: s,
          height: s,
          rx: 2,
          fill: heatFill(dayLevel(perDay[d])),
          "data-i": d,
        }),
      );
    }

    cellTooltips(root, (d) => ({
      title: fmtWeekdayMD(data.days[d]),
      total: usd(perDay[d]),
      foot: plural(msgsDay[d], "message"),
    }));

    calHost.setAttribute("role", "img");
    calHost.setAttribute("aria-label", `Calendar heat map of daily spend, ${weeks} weeks, ${usd(spent)} in total.`);
    calHost.replaceChildren(root);
    calHost.scrollLeft = calHost.scrollWidth;
  });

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

  byId("cap-when").textContent = `Busiest slot ${WEEKDAYS_PLURAL[Math.floor(peak / 24)]} around ${pad(peak % 24)}:00`;

  mount(hourHost, () => {
    const s = calendarCell(calHost.clientWidth, weeks);
    const cw = clamp(Math.floor((hourHost.clientWidth - HEAT_LABEL_W + HEAT_GAP) / 24) - HEAT_GAP, 9, 30);

    const pitchX = cw + HEAT_GAP;
    const pitchY = s + HEAT_GAP;
    const top = 18;
    const root = svg("svg", {
      width: HEAT_LABEL_W + 24 * pitchX - HEAT_GAP,
      height: top + 7 * pitchY - HEAT_GAP,
    });

    [0, 2, 4].forEach((row) => root.append(svg("text", { x: 0, y: top + row * pitchY + s - 2 }, [WEEKDAYS[row]])));

    [0, 6, 12, 18].forEach((hour) =>
      root.append(svg("text", { x: HEAT_LABEL_W + hour * pitchX, y: 10 }, [String(hour)])),
    );

    grid.forEach((v, k) => {
      root.append(
        svg("rect", {
          x: HEAT_LABEL_W + (k % 24) * pitchX,
          y: top + Math.floor(k / 24) * pitchY,
          width: cw,
          height: s,
          rx: 2,
          fill: heatFill(hourLevel(v)),
          "data-i": k,
        }),
      );
    });

    cellTooltips(root, (k) => ({
      title: `${WEEKDAYS[Math.floor(k / 24)]} ${pad(k % 24)}:00`,
      total: usd(grid[k]),
      foot: plural(gridMsgs[k], "message"),
    }));

    hourHost.setAttribute("role", "img");
    hourHost.setAttribute("aria-label", `Heat map of spend by hour and weekday. ${byId("cap-when").textContent}.`);
    hourHost.replaceChildren(root);
  });
}

export function buildHeatLegend() {
  const swatch = (level: number) => {
    const i = h("i");
    i.style.background = heatFill(level);
    return i;
  };

  fill(byId("heat-legend"), [
    h("span", { text: "Less" }),
    ...[0, 1, 2, 3, 4, 5].map(swatch),
    h("span", { text: "More" }),
  ]);
}
