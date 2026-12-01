import { sortedMonths } from "../aggregate.ts";
import { DEFAULT_PROVIDER, reconcileNote } from "../providers.ts";
import { bold, byCostDesc, dim, fmtNum, fmtUSD, renderGrid } from "./format.ts";
import {
  EMPTY_LINE,
  INDENT,
  archiveLines,
  headingLines,
  noteLines,
  scopeLine,
  undatedLines,
  warningLines,
} from "./table.ts";
import { surchargeLines } from "./surcharges.ts";
import type { MonthlyResult, ReportOptions } from "../types.ts";

// "2025-01" as "January 2025".
export function monthName(key: string) {
  const [year, month] = key.split("-").map(Number);

  return new Date(year, month - 1).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });
}

// Text report for `aggregateByMonth` results: one table per month.
export function renderMonthlyTable(
  result: MonthlyResult,
  { since, title, subtitle, provider = DEFAULT_PROVIDER, region, pricingFile, showNote = true }: ReportOptions,
) {
  const { months, total, skippedUndated } = result;
  const grids = renderGrid(
    sortedMonths(months).map(([key, month]) => ({
      title: monthName(key),
      rows: byCostDesc([...month.models]),
      total: month.total,
    })),
  );

  const lines = [...headingLines(title, subtitle), scopeLine(since, region)];

  if (!grids.length) lines.push("", EMPTY_LINE);

  for (const grid of grids) {
    lines.push("", ...grid.map((line) => INDENT + line));
  }

  if (grids.length)
    lines.push(
      "",
      `${INDENT}${bold(`All months  ${fmtUSD(total.costUSD)}`)}  ${dim(`${fmtNum(total.messages)} messages`)}`,
    );

  lines.push(...undatedLines(skippedUndated));
  lines.push(...archiveLines(result));
  lines.push(...warningLines(result, { region, pricingFile }));
  lines.push(...surchargeLines(result.surcharges));

  if (showNote) lines.push(...noteLines(reconcileNote([provider])));
  return lines.join("\n");
}
