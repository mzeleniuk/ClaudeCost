import { DEFAULT_PROVIDER, reconcileNote } from "../providers.ts";
import { DEFAULT_REGION, describeRegion } from "../regions.ts";
import { formatLocalDateTime } from "../since.ts";
import { INDENT, bold, dim, orderedGroups, renderGrid, warn } from "./format.ts";
import { surchargeLines } from "./surcharges.ts";
import type { AggregateResult, Grouping, PricingSummary, ReportOptions } from "../types.ts";

// The note for the default provider.
export const RECONCILE_NOTE = reconcileNote([DEFAULT_PROVIDER]);

// Section bodies sit under the "  ⎿  " branch. It is in format.ts so report files can share it.
export { INDENT };

// Report heading in the style of a Claude Code tool call.
export function headingLines(title: string = "Claude Code usage", subtitle?: string): string[] {
  return ["", `⏺ ${bold(title)}${subtitle ? ` ${dim(subtitle)}` : ""}`];
}

/**
 * What the report covers: the time range, plus the region when it is not
 * the default global endpoint.
 */
export function scopeLine(since: Date | null, region?: string) {
  const parts = [since ? `Since ${formatLocalDateTime(since)} local` : "All history"];

  if (region && region !== DEFAULT_REGION) {
    parts.push(`region ${describeRegion(region)}`);
  }

  return `  ⎿  ${dim(parts.join(", "))}`;
}

/**
 * Warnings printed under a report's table.
 * `pricingFile` names the pricing file the report used.
 */
export function warningLines(
  { unknownModels, notInRegion = [] }: Pick<PricingSummary, "unknownModels"> & { notInRegion?: string[] },
  { region, pricingFile = "pricing.config.json" }: { region?: string; pricingFile?: string } = {},
): string[] {
  const lines = [];

  if (unknownModels.length) {
    lines.push(
      "",
      `${INDENT}${warn("⚠")} Unknown models, priced at $0. Add them to ${pricingFile}`,
      ...unknownModels.map((m) => `${INDENT}  ${dim(m)}`),
    );
  }

  if (notInRegion.length) {
    lines.push(
      "",
      `${INDENT}${warn("⚠")} Not offered at the ${region} endpoint. Priced at ${region} rates anyway, so check your region setting`,
      ...notInRegion.map((m) => `${INDENT}  ${dim(m)}`),
    );
  }

  return lines;
}

// A note when usage from deleted transcripts is in the totals.
export function archiveLines({ archivedTranscripts }: Pick<PricingSummary, "archivedTranscripts">): string[] {
  if (!archivedTranscripts) return [];
  return [`${INDENT}${dim(`Includes ${archivedTranscripts} deleted transcript(s) kept in the usage store.`)}`];
}

// A note when messages without a timestamp were left out of the totals.
export function undatedLines(skippedUndated: number): string[] {
  if (skippedUndated <= 0) return [];
  return [`${INDENT}${dim(`Skipped ${skippedUndated} message(s) without a timestamp. They are not in any total.`)}`];
}

export const EMPTY_LINE = `${INDENT}${dim("No activity in this period.")}`;

// The note under a report. It names the bill of each provider the report priced.
export const noteLines = (text: string = RECONCILE_NOTE) => ["", `  ${dim(text)}`];

// Text report for `aggregate` results.
export function renderTable(
  result: AggregateResult,
  {
    groupBy,
    since,
    title,
    subtitle,
    provider = DEFAULT_PROVIDER,
    region,
    pricingFile,
    showNote = true,
  }: ReportOptions & { groupBy: Grouping | null },
) {
  const { groups, total } = result;

  const [grid] = renderGrid(
    [groupBy ? { rows: orderedGroups(groups, groupBy), total } : { rows: [["all models", total]] }],
    { label: groupBy ?? "model" },
  );

  const lines = [
    ...headingLines(title, subtitle),
    scopeLine(since, region),
    "",
    ...(total.messages ? grid.map((line) => INDENT + line) : [EMPTY_LINE]),
    ...undatedLines(result.skippedUndated),
    ...archiveLines(result),
    ...warningLines(result, { region, pricingFile }),
    ...surchargeLines(result.surcharges),
  ];

  if (showNote) lines.push(...noteLines(reconcileNote([provider])));
  return lines.join("\n");
}
