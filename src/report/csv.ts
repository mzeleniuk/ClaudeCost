import { sortedMonths } from "../aggregate.ts";
import { sumSurcharges } from "../totals.ts";
import { byCostDesc, fmtNum, orderedGroups, roundUSD } from "./format.ts";
import { undatedMessage } from "./skipped.ts";
import { surchargeNotes } from "./surcharges.ts";
import { notInRegionMessages } from "./unpriced.ts";
import type { ProfileReports } from "./profiles.ts";
import type { AggregateResult, Grouping, MonthlyResult, PricingSummary, Totals } from "../types.ts";

// One CSV row: the cells that name it, then its totals.
interface CsvRow {
  labels: string[];
  totals: Totals;
}

const TOTALS_HEADER = [
  "input_tokens",
  "output_tokens",
  "cache_write_tokens",
  "cache_read_tokens",
  "messages",
  "cost_usd",
];

const totalsCells = (t: Totals) => [
  t.inputTokens,
  t.outputTokens,
  t.cacheWriteTokens,
  t.cacheReadTokens,
  t.messages,
  roundUSD(t.costUSD),
];

/**
 * One CSV field. A field with a comma, quote or line break is quoted, and its
 * quotes are doubled. A text field that starts with a character a spreadsheet
 * reads as a formula gets a leading apostrophe, because project names come
 * from directory names.
 */
function csvField(cell: string | number) {
  if (typeof cell === "number") return String(cell);

  const text = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csvTable(labelHeader: string[], rows: CsvRow[]) {
  return [
    [...labelHeader, ...TOTALS_HEADER].map(csvField).join(","),
    ...rows.map(({ labels, totals }) => [...labels.map(csvField), ...totalsCells(totals)].join(",")),
  ].join("\n");
}

// The rows of an `aggregate` result: one per group, or one for the whole scan.
function usageRows(result: AggregateResult, groupBy: Grouping | null): CsvRow[] {
  if (!groupBy) return [{ labels: ["all models"], totals: result.total }];
  return orderedGroups(result.groups, groupBy).map(([name, totals]) => ({ labels: [name], totals }));
}

// The rows of an `aggregateByMonth` result: one per month and model, months oldest first.
function monthlyRows(result: MonthlyResult): CsvRow[] {
  return sortedMonths(result.months).flatMap(([key, month]) =>
    byCostDesc([...month.models]).map(([model, totals]) => ({ labels: [key, model], totals })),
  );
}

/**
 * Stderr warnings for what a table or a JSON report says in the report and a
 * CSV cannot: models the endpoint does not offer, usage kept from deleted
 * transcripts, messages without a timestamp and Claude API charges beyond the
 * token rates. Each scan comes with the region it was priced at.
 */
export function csvNotes(scans: { region: string; result: PricingSummary & { skippedUndated: number } }[]): string[] {
  const archived = scans.reduce((sum, { result }) => sum + result.archivedTranscripts, 0);
  const undated = undatedMessage(scans.reduce((sum, { result }) => sum + result.skippedUndated, 0));

  return [
    ...notInRegionMessages(scans.map(({ region, result }) => ({ region, models: result.notInRegion }))),
    ...(archived
      ? [
          `claude-cost: warning: the CSV rows include usage from ${fmtNum(archived)} deleted transcript(s) kept in the usage store.`,
        ]
      : []),
    ...(undated ? [undated] : []),
    ...surchargeNotes(sumSurcharges(scans.map(({ result }) => result.surcharges))),
  ];
}

/**
 * CSV for one scan, with a header and no total row, so a spreadsheet can sum
 * a column to the total. The first column is named by the grouping.
 */
export function renderUsageCsv(result: AggregateResult, { groupBy }: { groupBy: Grouping | null }) {
  return csvTable([groupBy ?? "model"], usageRows(result, groupBy));
}

// CSV for `aggregateByMonth` results, one row per month and model.
export function renderMonthlyCsv(result: MonthlyResult) {
  return csvTable(["month", "model"], monthlyRows(result));
}

/**
 * CSV for several profiles in one table. Each profile's rows start with its
 * name, and there is no row for the total across them.
 */
export function renderProfilesCsv(input: ProfileReports) {
  const withProfile = (name: string, rows: CsvRow[]) =>
    rows.map(({ labels, totals }) => ({ labels: [name, ...labels], totals }));

  if (input.byMonth) {
    const rows = input.reports.flatMap(({ profile, result }) => withProfile(profile.name, monthlyRows(result)));
    return csvTable(["profile", "month", "model"], rows);
  }

  const { groupBy } = input;
  const rows = input.reports.flatMap(({ profile, result }) => withProfile(profile.name, usageRows(result, groupBy)));

  return csvTable(["profile", groupBy ?? "model"], rows);
}
