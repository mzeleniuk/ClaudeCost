export function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Dashboard template is missing #${id}.`);
  return el;
}

export function h(
  tag: string,
  props: { class?: string; text?: string; title?: string; attrs?: Record<string, string> } = {},
  kids: (Node | null)[] = [],
) {
  const el = document.createElement(tag);

  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.title) el.title = props.title;

  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  for (const kid of kids) if (kid) el.append(kid);

  return el;
}

export function fill(el: HTMLElement, kids: (Node | null)[]) {
  el.replaceChildren(...kids.filter((k) => k !== null));
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function svg(tag: string, attrs: Record<string, string | number> = {}, kids: (string | Node)[] = []) {
  const el = document.createElementNS(SVG_NS, tag);

  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const kid of kids) el.append(kid);

  return el;
}

export function dot(color: string) {
  const el = h("i", { class: "dot" });
  el.style.background = color;

  return el;
}

const measureCtx = document.createElement("canvas").getContext("2d");
let bodyFont = "";

// Rendered width of chart text in px.
export function textWidth(text: string, size: number = 11) {
  if (!measureCtx) return text.length * size * 0.6;

  bodyFont ||= getComputedStyle(document.body).fontFamily;
  measureCtx.font = `${size}px ${bodyFont}`;

  return measureCtx.measureText(text).width;
}
