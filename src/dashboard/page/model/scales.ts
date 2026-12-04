// Round to two decimals for compact path data.
export const r2 = (n: number) => Math.round(n * 100) / 100;

export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

// Tick values from 0 up past `max`, spaced at least one cent apart.
export function niceTicks(max: number, target: number = 4) {
  if (!(max > 0)) return { ticks: [0, 1], step: 1 };

  const raw = max / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = Math.max(0.01, (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag);
  const n = Math.ceil(max / step - 1e-9);

  return { ticks: Array.from({ length: n + 1 }, (_, i) => r2(i * step)), step };
}

export function axisUsd(v: number, step: number) {
  if (v >= 1000) return `$${Number((v / 1000).toFixed(1))}k`;
  return step < 1 ? `$${v.toFixed(2)}` : `$${v}`;
}

// Path for a bar whose top corners are rounded.
export function barPath(x: number, y: number, w: number, hgt: number, r: number) {
  const rr = Math.min(r, w / 2, hgt);

  x = r2(x);
  y = r2(y);
  w = r2(w);
  hgt = r2(hgt);

  if (rr <= 0) return `M${x},${y}h${w}v${hgt}h${-w}z`;
  return `M${x},${y + hgt}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt}z`;
}

export const HEAT_GAP = 3;
export const HEAT_LABEL_W = 30;

/**
 * Maps spend to 0 (none) or 1-5, with the cut points at quintiles of the
 * non-zero values so a few big days do not wash out the rest.
 */
export function heatLevels(values: ArrayLike<number>) {
  const sorted = Array.from(values)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const max = sorted[sorted.length - 1] ?? 0;
  const cuts = [0.2, 0.4, 0.6, 0.8].map((q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);

  return (v: number) => (v <= 0 ? 0 : v >= max ? 5 : 1 + cuts.filter((c) => v > c).length);
}

export const heatFill = (level: number) => (level === 0 ? "var(--line)" : `var(--heat-${level})`);

// Cell size that fits the calendar into its panel, shared with the hour grid.
export function calendarCell(width: number, weeks: number) {
  return clamp(Math.floor((width - HEAT_LABEL_W + HEAT_GAP) / Math.max(weeks, 1)) - HEAT_GAP, 9, 16);
}
