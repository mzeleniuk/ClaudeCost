import { clamp } from "../model/scales.ts";
import { byId, dot, fill, h } from "./dom.ts";

// Tooltip controller, shared by every chart

export interface TipContent {
  title: string;
  total?: string;
  rows?: { color?: string; name: string; value: string }[];
  foot?: string;
}

// What a column chart gives the tooltip controller.
export interface ColumnHandle {
  host: HTMLElement;
  count: number;
  content: (i: number) => TipContent;
  anchor: (i: number) => { left: number; right: number; top: number; bottom: number; limit: number };
  highlight: (i: number | null) => void;
}

const tipEl = byId("tooltip");
let pinned: { handle: ColumnHandle; index: number } | null = null;
let shown: ColumnHandle | null = null;

function fillTip(c: TipContent) {
  fill(tipEl, [
    h("div", { class: "tip-head" }, [
      h("span", { text: c.title }),
      c.total ? h("span", { class: "tip-total", text: c.total }) : null,
    ]),
    c.rows?.length
      ? h(
          "div",
          { class: "tip-rows" },
          c.rows.map((r) =>
            h("div", { class: "tip-row" }, [
              r.color ? dot(r.color) : null,
              h("span", { class: "name", text: r.name }),
              h("span", { class: "val", text: r.value }),
            ]),
          ),
        )
      : null,
    c.foot ? h("div", { class: "tip-foot", text: c.foot }) : null,
  ]);
}

function moveTip(x: number, y: number) {
  tipEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function showColumn(handle: ColumnHandle, i: number, pointerY?: number) {
  if (shown && shown !== handle) shown.highlight(null);
  shown = handle;
  handle.highlight(i);
  fillTip(handle.content(i));
  tipEl.hidden = false;

  const a = handle.anchor(i);
  const w = tipEl.offsetWidth;
  const hgt = tipEl.offsetHeight;
  let x = a.right + 12;

  if (x + w > Math.min(a.limit, innerWidth - 8)) x = a.left - 12 - w;

  let y = pointerY === undefined ? a.top : pointerY - hgt / 2;
  y = clamp(y, a.top, Math.max(a.top, a.bottom - hgt));

  moveTip(Math.max(8, x), clamp(y, 8, Math.max(8, innerHeight - hgt - 8)));
}

// Tooltip that follows the pointer, used by the heat maps.
export function showPoint(c: TipContent, x: number, y: number) {
  if (pinned) return;

  fillTip(c);
  tipEl.hidden = false;

  const w = tipEl.offsetWidth;
  const hgt = tipEl.offsetHeight;
  const left = x + 14 + w > innerWidth - 8 ? x - 14 - w : x + 14;

  moveTip(Math.max(8, left), clamp(y + 14, 8, Math.max(8, innerHeight - hgt - 8)));
}

export function hideTip() {
  tipEl.hidden = true;
  shown?.highlight(null);
  shown = null;
}

// Hide and unpin. Called whenever the data under the tooltip changes.
export function resetTip() {
  pinned = null;
  delete tipEl.dataset.pinned;
  hideTip();
}

export function hoverColumn(handle: ColumnHandle, i: number, y: number) {
  if (!pinned) showColumn(handle, i, y);
}

export function leaveColumn(handle: ColumnHandle) {
  if (!pinned && shown === handle) hideTip();
}

export function pinColumn(handle: ColumnHandle, i: number, y: number) {
  if (pinned && pinned.handle === handle && pinned.index === i) {
    resetTip();
    return;
  }

  pinned = { handle, index: i };
  tipEl.dataset.pinned = "";
  showColumn(handle, i, y);
}

document.addEventListener("click", (e) => {
  if (pinned && !(e.target instanceof Node && pinned.handle.host.contains(e.target))) {
    resetTip();
  }
});

// Escape unpins the tooltip, and the arrow keys move a pinned one.
export function onTipKey(e: KeyboardEvent) {
  if (e.key === "Escape") {
    resetTip();
  } else if (pinned && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    e.preventDefault();

    const { handle } = pinned;

    pinned.index = clamp(pinned.index + (e.key === "ArrowLeft" ? -1 : 1), 0, handle.count - 1);
    showColumn(handle, pinned.index);
  }
}

// Wire hover tooltips onto cells that carry a data-i index.
export function cellTooltips(root: SVGElement, content: (i: number) => TipContent) {
  root.addEventListener("pointermove", (e) => {
    const t = e.target;
    const i = t instanceof SVGElement && t.dataset.i !== undefined ? Number(t.dataset.i) : -1;

    if (i < 0) hideTip();
    else showPoint(content(i), e.clientX, e.clientY);
  });

  root.addEventListener("pointerleave", () => {
    if (!pinned) hideTip();
  });
}
