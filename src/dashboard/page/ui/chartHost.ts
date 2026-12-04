import { matcher, messagesOf, sumOf } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { dot, fill, h } from "./dom.ts";
import { resetTip } from "./tooltip.ts";

// Chart hosts. Each chart is a draw function that reads its host's width, and a
// ResizeObserver redraws it when that width changes.

const drawers: Map<Element, () => void> = new Map();
const lastWidth: WeakMap<Element, number> = new WeakMap();
const pendingDraws: Set<Element> = new Set();
let frame = 0;

const resizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const width = Math.round(entry.contentRect.width);
    if (lastWidth.get(entry.target) === width) continue;

    lastWidth.set(entry.target, width);
    if (drawers.has(entry.target)) pendingDraws.add(entry.target);
  }

  if (pendingDraws.size && !frame) {
    frame = requestAnimationFrame(() => {
      frame = 0;
      resetTip();
      for (const host of pendingDraws) drawers.get(host)?.();
      pendingDraws.clear();
    });
  }
});

export function mount(host: HTMLElement, draw: () => void) {
  drawers.set(host, draw);
  resizeObserver.observe(host);
  lastWidth.set(host, Math.round(host.clientWidth));
  draw();
}

/**
 * Replace a chart with the empty message. Messages that cost $0, from a model
 * the pricing file does not list, are usage too, so the text says so.
 */
export function drawEmpty(dash: Dashboard, host: HTMLElement, height: number) {
  drawers.delete(host);
  host.removeAttribute("role");
  host.removeAttribute("aria-label");

  const unpriced = sumOf(dash, matcher(dash), messagesOf(dash)) > 0;
  const text = unpriced ? "Usage in this range is priced at $0." : "No usage in this range.";

  fill(host, [h("div", { class: "empty", text, attrs: { style: `height:${height}px` } })]);
}

export function renderLegend(host: HTMLElement, items: { color: string; label: string }[]) {
  fill(
    host,
    items.map((it) => h("span", {}, [dot(it.color), document.createTextNode(it.label)])),
  );

  host.hidden = items.length < 2;
}
