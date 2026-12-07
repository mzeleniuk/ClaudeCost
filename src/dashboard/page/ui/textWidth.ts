const measureCtx = document.createElement("canvas").getContext("2d");
let bodyFont = "";

// Rendered width of chart text in px.
export function textWidth(text: string, size: number = 11) {
  if (!measureCtx) return text.length * size * 0.6;

  bodyFont ||= getComputedStyle(document.body).fontFamily;
  measureCtx.font = `${size}px ${bodyFont}`;

  return measureCtx.measureText(text).width;
}
