import type { ComponentChild } from "preact";
import { useRef } from "preact/hooks";

import { arraySum } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { plural, usd, usdShort } from "../model/format.ts";
import { axisUsd, barPath, clamp, niceTicks, r2 } from "../model/scales.ts";
import { textWidth } from "./textWidth.ts";
import { type ColumnHandle, type TipContent, hoverColumn, leaveColumn, pinColumn } from "./tooltip.tsx";

// Column chart: stacked bars with a $ axis. Used for days, months and weeks.

export interface ColumnChartProps {
  // The element the chart sits in, and its width. Both are null until the host is measured.
  host: HTMLElement | null;
  width: number | null;
  height: number;
  segs: { color: string }[];
  cols: { values: number[]; total: number }[];
  line?: number[];
  totals?: boolean;
  labelAnchor?: "start" | "middle";
  xLabel: (i: number, slot: number) => string | null;
  tooltip: (i: number) => TipContent;
}

// Preact reuses the svg of the last draw, and the tooltip moves its hover column by hand, which Preact does not
// see. A new key for each draw gives a new svg, with the hover column hidden at x 0 as before.
let draws = 0;

export function ColumnChart(o: ColumnChartProps) {
  // The hover column and the svg are read and moved by the tooltip controller.
  const root = useRef<SVGSVGElement>(null);
  const hoverCol = useRef<SVGRectElement>(null);

  const w = o.width;
  const n = o.cols.length;
  if (!o.host || w === null || w < 60 || n === 0) return null;

  const top = o.totals ? 24 : 10;
  const bottom = 24;
  const right = 6;
  const yMax0 = Math.max(0.01, ...o.cols.map((c) => c.total), ...(o.line ?? []));
  const { ticks, step } = niceTicks(yMax0);
  const yMax = ticks[ticks.length - 1];
  const labels = ticks.map((t) => axisUsd(t, step));
  const left = Math.ceil(Math.max(...labels.map((l) => textWidth(l)))) + 12;
  const plotW = w - left - right;
  const plotH = o.height - top - bottom;
  const slot = plotW / n;
  const yOf = (v: number) => top + plotH * (1 - v / yMax);

  let gap = slot >= 8 ? 2 : 1;
  let bw = slot - gap;

  if (bw < 3) {
    gap = 0;
    bw = slot;
  }

  bw = Math.min(bw, 56);
  const barX = (i: number) => left + i * slot + (slot - bw) / 2;
  const segGap = bw >= 8 ? 2 : bw >= 4 ? 1 : 0;

  // Grid and y axis.
  const axis = ticks.flatMap((t, k) => {
    const y = r2(yOf(t)) + 0.5;
    return [
      <line key={`line-${k}`} class={k === 0 ? "base-line" : "grid-line"} x1={left} x2={w - right} y1={y} y2={y} />,
      <text key={`label-${k}`} x={left - 8} y={y + 4} text-anchor="end">
        {labels[k]}
      </text>,
    ];
  });

  // Bars.
  const bars = o.cols.flatMap((col, i) => {
    let topK = -1;
    col.values.forEach((v, k) => {
      if (v > 0) topK = k;
    });

    const out: ComponentChild[] = [];
    let acc = 0;
    col.values.forEach((v, k) => {
      if (v <= 0) return;

      const yBottom = yOf(acc);
      const yTop = yOf(acc + v);
      acc += v;
      let y = yTop;
      let hgt = Math.max(yBottom - yTop, 0.75);

      if (k !== topK && hgt > segGap + 1) {
        y += segGap;
        hgt -= segGap;
      }

      out.push(<path d={barPath(barX(i), y, bw, hgt, k === topK ? 2 : 0)} fill={o.segs[k].color} />);
    });

    if (o.totals && col.total > 0 && slot >= 30) {
      out.push(
        <text class="total" x={r2(left + i * slot + slot / 2)} y={r2(yOf(col.total) - 7)} text-anchor="middle">
          {usdShort(col.total)}
        </text>,
      );
    }

    return out;
  });

  // Trailing average.
  const avg =
    o.line && n > 1 ? (
      <path
        class="avg-line"
        d={o.line.map((v, i) => `${i ? "L" : "M"}${r2(left + i * slot + slot / 2)},${r2(yOf(v))}`).join("")}
      />
    ) : null;

  // X labels, thinned so they never overlap.
  const anchor = o.labelAnchor ?? "middle";
  const xLabels: ComponentChild[] = [];
  let lastEnd = -Infinity;

  for (let i = 0; i < n; i++) {
    const text = o.xLabel(i, slot);
    if (!text) continue;

    const tw = textWidth(text);
    const x = anchor === "start" ? left + i * slot : left + i * slot + slot / 2;
    const x0 = anchor === "start" ? x : x - tw / 2;
    if (x0 < lastEnd + 8 || x0 + tw > w) continue;

    lastEnd = x0 + tw;
    xLabels.push(
      <text x={r2(x)} y={o.height - 6} text-anchor={anchor}>
        {text}
      </text>,
    );
  }

  const handle: ColumnHandle = {
    host: o.host,
    count: n,
    content: o.tooltip,
    anchor(i) {
      const r = root.current!.getBoundingClientRect();
      return {
        left: r.left + left + i * slot,
        right: r.left + left + (i + 1) * slot,
        top: r.top + top,
        bottom: r.top + top + plotH,
        limit: r.right,
      };
    },
    highlight(i) {
      if (i === null) {
        hoverCol.current?.setAttribute("visibility", "hidden");
      } else {
        hoverCol.current?.setAttribute("x", String(r2(left + i * slot)));
        hoverCol.current?.setAttribute("visibility", "visible");
      }
    },
  };

  const indexAt = (e: PointerEvent | MouseEvent) =>
    clamp(Math.floor((e.clientX - root.current!.getBoundingClientRect().left - left) / slot), 0, n - 1);

  return (
    <svg key={draws++} ref={root} width={w} height={o.height} viewBox={`0 0 ${w} ${o.height}`}>
      {axis}
      {/* Hover column sits behind the bars. */}
      <rect ref={hoverCol} class="hover-col" x={0} y={0} width={slot} height={top + plotH} visibility="hidden" />
      {bars}
      {avg}
      {xLabels}
      {/* One transparent target over the whole plot, so the pointer never misses a gap. */}
      <rect
        class="hit"
        x={left}
        y={0}
        width={plotW}
        height={o.height - bottom + 14}
        onPointerMove={(e) => hoverColumn(handle, indexAt(e), e.clientY)}
        onPointerLeave={() => leaveColumn(handle)}
        onClick={(e) => pinColumn(handle, indexAt(e), e.clientY)}
      />
    </svg>
  );
}

// Tooltip content for a column of per-model spend.
export function modelTip(
  title: string,
  values: ArrayLike<number>,
  segs: { label: string; color: string }[],
  messages: number,
): TipContent {
  const rows = segs
    .map((s, k) => ({ color: s.color, name: s.label, value: values[k] }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .map((r) => ({ color: r.color, name: r.name, value: usd(r.value) }));

  return {
    title,
    total: usd(arraySum(values)),
    rows,
    foot: plural(messages, "message"),
  };
}

// The segments of a column chart stacked by model, in the order of the model list.
export function modelSegments(dash: Dashboard) {
  return dash.modelInfo.map((m, i) => ({
    label: m.name,
    color: dash.modelColors[i],
  }));
}
