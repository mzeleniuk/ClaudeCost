const usdFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

// $1,883.72
export const usd = (n: number) => usdFormat.format(n);

// $1.2k for chart labels.
export function usdShort(n: number) {
  if (n >= 10000) return `$${Math.round(n / 1000)}k`;
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}k`;
  if (n < 10) return `$${n.toFixed(2)}`;
  return `$${Math.round(n)}`;
}

// 88.1M
export function compact(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

export const count = (n: number) => n.toLocaleString("en-US");
export const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? "" : "s"}`;

// Share as a percentage string.
export function pct(part: number, whole: number) {
  if (whole <= 0) return "0%";

  const v = (part / whole) * 100;
  if (v > 0 && v < 0.1) return "<0.1%";

  return v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
}
