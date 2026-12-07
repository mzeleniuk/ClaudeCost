import { matcher, messagesOf, sumOf } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";

export function Empty({ height, text }: { height: number; text: string }) {
  return (
    <div class="empty" style={`height:${height}px`}>
      {text}
    </div>
  );
}

/**
 * The text of an empty chart. Messages that cost $0, from a model the pricing
 * file does not list, are usage too, so the text says so.
 */
export function emptyText(dash: Dashboard) {
  const unpriced = sumOf(dash, matcher(dash), messagesOf(dash)) > 0;
  return unpriced ? "Usage in this range is priced at $0." : "No usage in this range.";
}
