import type { RefObject } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";

import { resetTip } from "./tooltip.tsx";

// Chart widths. Each chart draws from the width of its host, and one ResizeObserver
// sets the width again when it changes.

const setters: Map<Element, (width: number) => void> = new Map();
const lastWidth: WeakMap<Element, number> = new WeakMap();
const pendingDraws: Set<Element> = new Set();
let frame = 0;

const resizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const width = Math.round(entry.contentRect.width);
    if (lastWidth.get(entry.target) === width) continue;

    lastWidth.set(entry.target, width);
    if (setters.has(entry.target)) pendingDraws.add(entry.target);
  }

  if (pendingDraws.size && !frame) {
    frame = requestAnimationFrame(() => {
      frame = 0;
      resetTip();
      for (const host of pendingDraws) setters.get(host)?.(host.clientWidth);
      pendingDraws.clear();
    });
  }
});

/**
 * The width of a chart host, or null until it is measured. The first width is
 * set in a layout effect, so the chart draws before the first paint.
 */
export function useWidth(host: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;

    setters.set(el, setWidth);
    lastWidth.set(el, Math.round(el.clientWidth));
    resizeObserver.observe(el);
    setWidth(el.clientWidth);

    return () => {
      setters.delete(el);
      pendingDraws.delete(el);
      resizeObserver.unobserve(el);
    };
  }, [host]);

  return width;
}
