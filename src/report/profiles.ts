import { reconcileNote } from "../providers.ts";
import { sumSurcharges, sumTotals } from "../totals.ts";
import { budgetJson } from "./budget.ts";
import { compareJson } from "./compare.ts";
import { renderProfilesCsv } from "./csv.ts";
import { COST_COLUMNS, formatJson, renderGrid, roundCost } from "./format.ts";
import { buildUsageProfile } from "./json.ts";
import { buildMonthlyProfile } from "./monthlyJson.ts";
import { renderMonthlyTable } from "./monthlyTable.ts";
import { surchargeLines, surchargesJson } from "./surcharges.ts";
import { INDENT, headingLines, noteLines, renderTable } from "./table.ts";
import type { Provider } from "../providers.ts";
import type {
  AggregateResult,
  BudgetReport,
  CompareReport,
  Grouping,
  MonthlyResult,
  Profile,
  PricingSummary,
} from "../types.ts";

// One profile's scan, ready to print.
export interface ProfileReport<R extends PricingSummary> {
  pricingFile: string;
  profile: Profile;
  provider: Provider;
  region: string;
  result: R;
}

function profilesTotal(reports: ProfileReport<PricingSummary>[]) {
  return roundCost(sumTotals(reports.map((report) => report.result.total)));
}

// The charges beyond the token rates, added up over every profile. Nothing when no profile had one.
function profilesSurcharges(reports: ProfileReport<PricingSummary>[]) {
  return sumSurcharges(reports.map((report) => report.result.surcharges));
}

function buildProfilesUsage(
  reports: ProfileReport<AggregateResult>[],
  {
    budget,
    compare,
    groupBy,
    since,
  }: { budget?: BudgetReport | null; compare?: CompareReport | null; groupBy: Grouping | null; since: Date | null },
) {
  return {
    ...(budget && { budget: budgetJson(budget) }),
    ...(compare && { compare: compareJson(compare) }),
    generatedAt: new Date().toISOString(),
    since: since ? since.toISOString() : null,
    groupedBy: groupBy ?? "none",
    ...(groupBy === "day" && {
      skippedUndated: reports.reduce((sum, report) => sum + report.result.skippedUndated, 0),
    }),
    profiles: reports.map(({ profile, provider, region, result }) => ({
      name: profile.name,
      dir: profile.dir,
      provider,
      region,
      ...buildUsageProfile(result, { groupBy }),
    })),
    ...surchargesJson(profilesSurcharges(reports)),
    total: profilesTotal(reports),
  };
}

function buildProfilesMonthly(
  reports: ProfileReport<MonthlyResult>[],
  { budget, since }: { budget?: BudgetReport | null; since: Date | null },
) {
  return {
    ...(budget && { budget: budgetJson(budget) }),
    generatedAt: new Date().toISOString(),
    groupedBy: "month-model",
    since: since ? since.toISOString() : null,
    profiles: reports.map(({ profile, provider, region, result }) => ({
      name: profile.name,
      dir: profile.dir,
      provider,
      region,
      ...buildMonthlyProfile(result),
    })),
    skippedUndated: reports.reduce((sum, report) => sum + report.result.skippedUndated, 0),
    ...surchargesJson(profilesSurcharges(reports)),
    total: profilesTotal(reports),
  };
}

/**
 * Every profile's scan. Monthly scans come from `aggregateByMonth`, and the
 * rest from `aggregate`, grouped by `groupBy` when it is set.
 */
export type ProfileReports =
  | { byMonth: false; groupBy: Grouping | null; reports: ProfileReport<AggregateResult>[] }
  | { byMonth: true; reports: ProfileReport<MonthlyResult>[] };

/**
 * One section per profile, then a total across all of them.
 * The reconciliation note is printed once, after the grand total.
 * With `csv`, one table with a profile column and no total row.
 */
export function renderProfileReports(
  input: ProfileReports,
  {
    since,
    json,
    csv = false,
    budget,
    compare,
  }: {
    since: Date | null;
    json: boolean;
    csv?: boolean;
    budget?: BudgetReport | null;
    compare?: CompareReport | null;
  },
) {
  const { reports } = input;

  if (csv) return renderProfilesCsv(input);

  if (json) {
    return formatJson(
      input.byMonth
        ? buildProfilesMonthly(input.reports, { budget, since })
        : buildProfilesUsage(input.reports, { budget, compare, groupBy: input.groupBy, since }),
    );
  }

  const sectionOptions = ({ profile, provider, region, pricingFile }: ProfileReport<PricingSummary>) => ({
    since,
    title: profile.name,
    subtitle: profile.configuredDir,
    provider,
    region,
    pricingFile,
    showNote: false,
  });

  const sections = input.byMonth
    ? input.reports.map((report) => renderMonthlyTable(report.result, sectionOptions(report)))
    : input.reports.map((report) => renderTable(report.result, { ...sectionOptions(report), groupBy: input.groupBy }));

  const [summary] = renderGrid(
    [
      {
        rows: reports.map(({ profile, result }) => [profile.name, result.total]),
        total: profilesTotal(reports),
      },
    ],
    { label: "profile", columns: COST_COLUMNS },
  );

  return [
    ...sections,
    ...headingLines("All profiles"),
    ...summary.map((line, i) => (i === 0 ? "  ⎿  " : INDENT) + line),
    ...(reports.filter((report) => report.result.surcharges).length > 1
      ? surchargeLines(profilesSurcharges(reports))
      : []),
    ...noteLines(reconcileNote(reports.map((report) => report.provider))),
  ].join("\n");
}
