import type { ComponentChildren, RefObject } from "preact";

// The element a chart sits in. It has a role and a label while the chart shows, and neither while the range is empty.
export function ChartHost({
  id,
  class: className = "chart",
  label,
  hostRef,
  children,
}: {
  id: string;
  class?: string;
  label?: string;
  hostRef: RefObject<HTMLDivElement | null>;
  children: ComponentChildren;
}) {
  return (
    <div class={className} id={id} role={label === undefined ? undefined : "img"} aria-label={label} ref={hostRef}>
      {children}
    </div>
  );
}
