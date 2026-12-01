import { budgetJson } from "./budget.ts";
import { compareJson } from "./compare.ts";
import { formatJson, orderedGroups, roundCost } from "./format.ts";
import { skippedLines } from "./skipped.ts";
import { surchargesJson } from "./surcharges.ts";
import type { Provider } from "../providers.ts";
import type { AggregateResult, BudgetReport, CompareReport, Grouping } from "../types.ts";

// The JSON key that holds the totals of each grouping.
const GROUP_KEYS = { model: "byModel", project: "byProject", day: "byDay" } as const;

/**
 * The totals per group under the key for the grouping, and the messages
 * grouping by day left out for lack of a timestamp. Models keep the order the
 * scan met them in. Projects come dearest first and days oldest first.
 */
function groupedJson({ groups, skippedUndated }: AggregateResult, groupBy: Grouping | null) {
  if (!groupBy) return {};

  const rows = groupBy === "model" ? [...groups] : orderedGroups(groups, groupBy);

  return {
    [GROUP_KEYS[groupBy]]: Object.fromEntries(rows.map(([name, totals]) => [name, roundCost(totals)])),
    ...(groupBy === "day" && { skippedUndated }),
  };
}

// Totals for one scan, without the report envelope.
export function buildUsageProfile(result: AggregateResult, { groupBy }: { groupBy: Grouping | null }) {
  const { archivedTranscripts, notInRegion, parse, total, unknownModels } = result;

  return {
    archivedTranscripts,
    notInRegion,
    skippedLines: skippedLines(parse),
    total: roundCost(total),
    unknownModels,
    ...surchargesJson(result.surcharges),
    ...groupedJson(result, groupBy),
  };
}

// JSON report for `aggregate` results.
export function renderJson(
  result: AggregateResult,
  {
    budget,
    compare,
    groupBy,
    since,
    provider,
    region,
  }: {
    budget?: BudgetReport | null;
    compare?: CompareReport | null;
    groupBy: Grouping | null;
    since: Date | null;
    provider?: Provider;
    region?: string;
  },
) {
  // `grouped` carries the surcharges key, when the scan had any, with the groups.
  const { archivedTranscripts, notInRegion, skippedLines, total, unknownModels, ...grouped } = buildUsageProfile(
    result,
    { groupBy },
  );

  return formatJson({
    ...(budget && { budget: budgetJson(budget) }),
    ...(compare && { compare: compareJson(compare) }),
    archivedTranscripts,
    generatedAt: new Date().toISOString(),
    groupedBy: groupBy ?? "none",
    notInRegion,
    provider,
    region,
    since: since ? since.toISOString() : null,
    skippedLines,
    total,
    unknownModels,
    ...grouped,
  });
}
