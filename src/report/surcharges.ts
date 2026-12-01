import { INDENT, dim, fmtNum, fmtUSD, roundUSD, warn } from "./format.ts";
import type { Surcharges } from "../types.ts";

// "1 message", "2 messages". `plural` is the form for any other count.
const countOf = (n: number, word: string, plural = `${word}s`) => `${fmtNum(n)} ${n === 1 ? word : plural}`;

/**
 * The Claude API charges that sit on top of the token rates, one line each,
 * and a warning for models marked fast that have no fast mode. The lines name
 * what each charge added to the total above them. Nothing is printed when the
 * scan had none, so a report without these charges reads as before.
 */
export function surchargeLines(surcharges: Surcharges | undefined): string[] {
  if (!surcharges) return [];

  const { fast, usGeo, webSearch, fastWithoutMode } = surcharges;
  const lines: string[] = [];

  if (fast.messages) {
    lines.push(`${INDENT}${dim(`Fast mode added ${fmtUSD(fast.usd)} over ${countOf(fast.messages, "message")}.`)}`);
  }

  if (usGeo.messages) {
    lines.push(
      `${INDENT}${dim(`US-only inference added ${fmtUSD(usGeo.usd)} over ${countOf(usGeo.messages, "message")}.`)}`,
    );
  }

  if (webSearch.searches) {
    lines.push(
      `${INDENT}${dim(`Web search added ${fmtUSD(webSearch.usd)} for ${countOf(webSearch.searches, "search", "searches")}.`)}`,
    );
  }

  if (fastWithoutMode.length) {
    lines.push(
      `${INDENT}${warn("⚠")} Marked fast, but the model has no fast mode. Priced at the standard rate`,
      ...fastWithoutMode.map((m) => `${INDENT}  ${dim(m)}`),
    );
  }

  return lines.length ? ["", ...lines] : [];
}

// The `surcharges` key of a JSON report, or nothing when the scan had no such charge.
export function surchargesJson(surcharges: Surcharges | undefined) {
  if (!surcharges) return {};

  const { fast, usGeo, webSearch, fastWithoutMode } = surcharges;

  return {
    surcharges: {
      fast: { messages: fast.messages, usd: roundUSD(fast.usd) },
      usGeo: { messages: usGeo.messages, usd: roundUSD(usGeo.usd) },
      webSearch: { searches: webSearch.searches, usd: roundUSD(webSearch.usd) },
      fastWithoutMode,
    },
  };
}

// One stderr line for each charge that a CSV cannot carry, since a CSV has no place for it.
export function surchargeNotes(surcharges: Surcharges | undefined): string[] {
  if (!surcharges) return [];

  const { fast, usGeo, webSearch, fastWithoutMode } = surcharges;
  const parts: string[] = [];
  const notes: string[] = [];

  if (fast.messages) parts.push(`fast mode added ${fmtUSD(fast.usd)}`);
  if (usGeo.messages) parts.push(`US-only inference added ${fmtUSD(usGeo.usd)}`);
  if (webSearch.searches) parts.push(`web search added ${fmtUSD(webSearch.usd)}`);

  if (parts.length) {
    notes.push(`claude-cost: note: the CSV costs include charges beyond the token rates: ${parts.join(", ")}.`);
  }

  if (fastWithoutMode.length) {
    notes.push(
      `claude-cost: warning: marked fast, but the model has no fast mode, so it is priced at the standard rate: ${fastWithoutMode.join(", ")}`,
    );
  }

  return notes;
}
