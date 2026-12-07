import { render } from "preact";

import { clamp } from "../model/scales.ts";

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

// A detached element stands in until App renders the real one, so a reset before the first render has no effect.
let tipEl = document.createElement("div");
let pinned: { handle: ColumnHandle; index: number } | null = null;
let shown: ColumnHandle | null = null;

// App renders the tooltip once. After that this controller owns its children, hidden, style and data-pinned.
// Preact writes a prop only when its value changes, and these props never change.
export function Tooltip() {
  return (
    <div
      class="tooltip"
      id="tooltip"
      role="status"
      hidden
      ref={(el) => {
        if (el) tipEl = el;
      }}
    />
  );
}

function TipBody({ c }: { c: TipContent }) {
  return (
    <>
      <div class="tip-head">
        <span>{c.title}</span>
        {c.total ? <span class="tip-total">{c.total}</span> : null}
      </div>

      {c.rows?.length ? (
        <div class="tip-rows">
          {c.rows.map((r) => (
            <div class="tip-row" key={r.name}>
              {r.color ? <i class="dot" style={{ background: r.color }} /> : null}
              <span class="name">{r.name}</span>
              <span class="val">{r.value}</span>
            </div>
          ))}
        </div>
      ) : null}

      {c.foot ? <div class="tip-foot">{c.foot}</div> : null}
    </>
  );
}

// A top-level render is synchronous, so the tooltip can be measured right after it is filled.
function fillTip(c: TipContent) {
  render(<TipBody c={c} />, tipEl);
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

// Hover tooltips for cells that carry a data-i index, as props for their svg.
export function cellTooltip(content: (i: number) => TipContent) {
  return {
    onPointerMove(e: PointerEvent) {
      const t = e.target;
      const i = t instanceof SVGElement && t.dataset.i !== undefined ? Number(t.dataset.i) : -1;

      // showPoint leaves a pinned column tooltip alone, so a gap between cells does too.
      if (i >= 0) showPoint(content(i), e.clientX, e.clientY);
      else if (!pinned) hideTip();
    },
    onPointerLeave() {
      if (!pinned) hideTip();
    },
  };
}
