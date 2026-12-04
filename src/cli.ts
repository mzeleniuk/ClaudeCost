import path from "node:path";
import { parseArgs } from "node:util";

import { aggregate, aggregateByMonth } from "./aggregate.ts";
import { backupStore } from "./backup.ts";
import { buildBudget, parseBudget } from "./budget.ts";
import { parseCompare, periodUsage, previousPeriod } from "./compare.ts";
import { readEvents } from "./events.ts";
import { emptyParseStats } from "./parse.ts";
import { loadPricing, priceForModel } from "./pricing.ts";
import { labelProjects, projectFolderOf } from "./projectGroups.ts";
import { loadProfiles } from "./profiles.ts";
import { PROVIDERS, checkProviderRegion, validateProvider } from "./providers.ts";
import { BEDROCK_REGIONS, DEFAULT_REGION, VERTEX_REGIONS, validateRegion } from "./regions.ts";
import { loadSettings } from "./settings.ts";
import { monthKey, parseSince, startOfMonth } from "./since.ts";
import { expandHome, resolveTranscriptDirs } from "./config.ts";
import { collectDashboard } from "./dashboard/collect.ts";
import { fileLink, summarizeDashboard, summarizeTokens, writeDashboardFile } from "./dashboard/output.ts";
import { renderDashboard } from "./dashboard/render.ts";
import { budgetLines, overBudgetMessages, paceMessages } from "./report/budget.ts";
import { compareLines } from "./report/compare.ts";
import { csvNotes, renderMonthlyCsv, renderUsageCsv } from "./report/csv.ts";
import { renderJson } from "./report/json.ts";
import { renderMonthlyJson } from "./report/monthlyJson.ts";
import { renderMonthlyTable } from "./report/monthlyTable.ts";
import { renderProfileReports } from "./report/profiles.ts";
import { dim } from "./report/format.ts";
import { errorMessage } from "./validate.ts";
import { renderTable } from "./report/table.ts";
import { skippedMessage } from "./report/skipped.ts";
import { unpricedMessages } from "./report/unpriced.ts";
import type { DashboardSource } from "./dashboard/collect.ts";
import type { StoreMode } from "./events.ts";
import type { Provider } from "./providers.ts";
import type { ProfileReport } from "./report/profiles.ts";
import type { Unpriced } from "./report/unpriced.ts";
import type {
  AggregateResult,
  BudgetReport,
  CompareReport,
  Grouping,
  MonthlyResult,
  ParseStats,
  Period,
  PricingSummary,
  PricingTable,
  Profile,
} from "./types.ts";

// How reports name the bundled pricing file.
const DEFAULT_PRICING_NAME = "pricing.config.json";

// File name --dashboard uses in the store folder when --out is not given.
const DEFAULT_DASHBOARD_NAME = "dashboard.html";

const HELP = `
claude-cost — approximate local cost tracking for Claude Code (Vertex AI, Amazon Bedrock or the Claude API)

USAGE
  claude-cost [options]

OPTIONS
  --since <value>     Only include activity since this point.
                      Relative: 7d, 24h, 90m, 2w  |  today
                      Date: 2025-01-15 (local midnight)
                      Date and time: 2025-01-15T10:00 (local) or with Z/+02:00
  --monthly           Only include activity since the start of the current month.
  --by-month          Break down totals per month and per model (all history).
  --by-model          Break down totals per model. Not needed with --by-month.
  --by-project        Break down totals per project, the folder a transcript
                      sits in. Names match the dashboard.
  --by-day            Break down totals per local day, oldest first. Messages
                      without a timestamp are left out and counted.
                      Use one of --by-model, --by-project, --by-day and
                      --by-month. They cannot be combined.
  --json              Output machine-readable JSON instead of a table.
  --csv               Output CSV instead of a table, one row per group with
                      no total row, so a spreadsheet can sum a column. Warnings
                      stay on stderr. Not with --json, --dashboard or
                      --compare.
  --dashboard         Write an HTML dashboard of all your usage to one file.
                      It works offline and filters in the browser. It lists
                      project names and spend, so keep it private.
                      Prints a file:// link to open in any browser.
                      Not with --json, --by-model, --by-month or --monthly.
  --out <path>        Where --dashboard writes. Default: dashboard.html in
                      the store folder (data/, see "storeDir" below).
  --dir <path>        Override the transcript directory to scan.
                      Ignores profiles.config.json.
  --pricing <path>    Use a custom pricing JSON file.
                      Overrides any per-profile pricing file.
  --provider <name>   Who bills your usage: ${PROVIDERS.join(", ")}. Default: vertex.
                      Overrides the provider in settings.config.json and in
                      profiles. All use the rates in pricing.config.json.
  --region <name>     Endpoint you call. Non-global endpoints cost 10% more.
                      Overrides the region in settings.config.json and in
                      profiles. Each provider has its own:
                      vertex: ${VERTEX_REGIONS.join(", ")}
                      bedrock: ${BEDROCK_REGIONS.join(", ")}
                      anthropic: global
  --compare previous  Set the period --since or --monthly picks against the
                      period of the same length right before it, and print the
                      change in cost. For --monthly, that is the same stretch
                      of the previous month, up to the same day and time.
                      With --by-model it lists the change per model. With
                      --json it adds a "compare" key. Not with --by-month or
                      --dashboard.
  --budget <usd>      Warn on stderr when this month's spend passes <usd>.
                      The month is the current calendar month in local time,
                      whatever --since says. Overrides "budget" in
                      settings.config.json. With --strict the run exits with
                      status 1 instead of only warning.
  --forecast          Project this month's spend to the end of the month from
                      the pace so far. It needs one full day of the month.
                      With a budget, it warns when the projection passes it.
  --strict            Exit with status 1 when usage comes from a model the
                      pricing file does not list, when transcript lines with
                      usage could not be read, or when this month's spend
                      passes the budget. The report still prints.
                      Without this flag such a run prints a warning on
                      stderr and exits with status 0.
  --backup <path>     Copy the usage store into a new claude-cost-backup-<time>
                      folder inside <path>, then exit. Nothing is overwritten.
                      Use it on its own, with no other option.
  --no-cache          Read every transcript from disk and leave the usage
                      store alone. Totals miss deleted transcripts.
  --rebuild-cache     Read every transcript on disk again and rewrite the
                      usage store. Keeps usage from deleted transcripts.
  -h, --help          Show this help.

SETTINGS
  settings.config.json next to this program sets defaults. Copy
  settings.config.example.json to get started. "provider" defaults to vertex
  and "region" to global.
  "storeDir" defaults to the data folder next to this program. "budget" is a
  monthly limit in USD and is off unless set.

USAGE STORE
  Usage read from transcripts is saved in the store, one file per
  transcript directory, so later runs read only new transcript data. Claude
  Code deletes transcripts after cleanupPeriodDays, 30 days by default. Their
  usage stays in the store and in the totals, so back the store up with
  --backup. It may be the only copy of that history. To restore, copy the
  files from a backup folder into the store folder.

PROFILES
  If profiles.config.json exists next to this program, each listed Claude
  config directory is calculated and printed separately. Copy
  profiles.config.example.json to get started. Without that file, transcripts
  from the default Claude config directories are merged into one report, or
  only from CLAUDE_CONFIG_DIR when it is set.

EXAMPLES
  claude-cost
  claude-cost --by-month
  claude-cost --by-month --since 2025-01-01 --json
  claude-cost --dir ~/.claude/projects --pricing ./my-prices.json
  claude-cost --strict --json > usage.json
  claude-cost --since 7d --compare previous
  claude-cost --monthly --by-model --compare previous
  claude-cost --budget 200 --forecast
  claude-cost --budget 200 --strict --since 7d
  claude-cost --region us --by-model
  claude-cost --provider anthropic --monthly
  claude-cost --monthly --by-model
  claude-cost --since 7d --by-model
  claude-cost --since today --json
  claude-cost --dashboard
  claude-cost --dashboard --since 30d --out ~/Desktop/cost.html
  claude-cost --backup ~/Documents/claude-cost-backups
`;

// What a scan needs besides the directories to read. `until` is exclusive.
interface Scan {
  pricing: PricingTable;
  since: Date | null;
  until?: Date | null;
  store: StoreMode;
}

// Scan transcripts in `dirs`, drop duplicate snapshots and total them, grouped by model, project or day on request.
async function collectUsage(dirs: string[], { pricing, since, until, store }: Scan, groupBy: Grouping | null) {
  const parse = emptyParseStats();

  const result = await aggregate(await readEvents(dirs, store, parse), {
    pricing,
    since,
    until,
    groupBy,
    projectOf: groupBy === "project" ? projectFolderOf(dirs) : undefined,
    parse,
  });

  // Groups are keyed by project folder until here, so two folders with one label stay apart.
  return groupBy === "project" ? { ...result, groups: labelProjects(result.groups) } : result;
}

// Scan transcripts in `dirs`, drop duplicate snapshots and total them per month and model.
async function collectMonthly(dirs: string[], { pricing, since, store }: Scan) {
  const parse = emptyParseStats();
  return aggregateByMonth(await readEvents(dirs, store, parse), { pricing, since, parse });
}

// One report per profile, each scanned with the provider, region and pricing file that profile resolves to.
async function collectProfileReports<R extends PricingSummary>(
  profiles: Profile[],
  flags: SourceFlags,
  collect: (dirs: string[], pricing: PricingTable) => Promise<R>,
): Promise<ProfileReport<R>[]> {
  const reports = [];

  for (const profile of profiles) {
    const { provider, region, pricingFile, pricing } = resolveSource({ profile, ...flags });
    reports.push({ profile, provider, region, pricingFile, result: await collect([profile.projectsDir], pricing) });
  }

  return reports;
}

// Where a report came from and how it is labeled.
interface Origin {
  provider: Provider;
  region: string;
  pricingFile: string;
}

function renderUsage(
  result: AggregateResult,
  {
    groupBy,
    since,
    provider,
    region,
    pricingFile,
    json,
    csv,
    budget,
    compare,
  }: Origin & {
    groupBy: Grouping | null;
    since: Date | null;
    json: boolean;
    csv: boolean;
    budget: BudgetReport | null;
    compare: CompareReport | null;
  },
) {
  const opts = { groupBy, since, provider, region, pricingFile };

  if (csv) return renderUsageCsv(result, { groupBy });
  return json ? renderJson(result, { ...opts, budget, compare }) : renderTable(result, opts);
}

function renderMonthly(
  result: MonthlyResult,
  {
    since,
    provider,
    region,
    pricingFile,
    json,
    csv,
    budget,
  }: Origin & { since: Date | null; json: boolean; csv: boolean; budget: BudgetReport | null },
) {
  const opts = { since, provider, region, pricingFile };

  if (csv) return renderMonthlyCsv(result);
  return json ? renderMonthlyJson(result, { ...opts, budget }) : renderMonthlyTable(result, opts);
}

/**
 * Provider, region and pricing file for one source. A flag beats the profile,
 * and the profile beats the settings. `profile` is null when --dir is used.
 * A region belongs to a provider. The settings' region applies only when the
 * source uses the settings' provider, and any other source starts at global.
 * A flag or profile region the provider does not have is an error.
 */
export function resolveSource({
  profile,
  pricingFlag,
  providerFlag,
  regionFlag,
  settings,
}: SourceFlags & { profile: Profile | null }) {
  const provider = providerFlag || profile?.provider || settings.provider;
  let region = DEFAULT_REGION;

  if (regionFlag) {
    checkProviderRegion(provider, regionFlag, "--region");
    region = regionFlag;
  } else if (profile?.region) {
    checkProviderRegion(provider, profile.region, `profile "${profile.name}"`);
    region = profile.region;
  } else if (provider === settings.provider) {
    region = settings.region;
  }

  const pricingPath = pricingFlag || profile?.pricing || undefined;

  return {
    provider,
    region,
    pricingFile: pricingPath ?? DEFAULT_PRICING_NAME,
    pricing: loadPricing(pricingPath, region, provider),
  };
}

// What decides a source's provider, region and pricing file.
export interface SourceFlags {
  pricingFlag: string | undefined;
  providerFlag: Provider | null;
  regionFlag: string | null;
  settings: { provider: Provider; region: string };
}

interface SourceInput extends SourceFlags {
  profiles: Profile[] | null;
  dir: string | undefined;
}

// Transcript directories to read, with the pricing they are priced at.
interface Source {
  dirs: string[];
  pricing: PricingTable;
  pricingFile: string;
}

/**
 * The sources a second scan reads: one per profile, or the directories --dir
 * names. Each is priced with its own pricing file, provider and region.
 */
function scanSources({ profiles, dir, ...sourceFlags }: SourceInput): Source[] {
  if (!profiles) {
    const { pricing, pricingFile } = resolveSource({ profile: null, ...sourceFlags });
    return [{ dirs: resolveTranscriptDirs(dir), pricing, pricingFile }];
  }

  return profiles.map((profile) => {
    const { pricing, pricingFile } = resolveSource({ profile, ...sourceFlags });
    return { dirs: [profile.projectsDir], pricing, pricingFile };
  });
}

/**
 * The current month's spend across every profile, or across the directories
 * --dir names, for --budget and --forecast. It reads the month whatever
 * --since says, and it prices each profile with its own pricing file and region.
 */
async function collectBudget(
  input: SourceInput,
  {
    limit,
    forecast,
    store,
    now = new Date(),
  }: { limit: number | null; forecast: boolean; store: StoreMode; now?: Date },
): Promise<BudgetReport> {
  const since = startOfMonth(now);
  const key = monthKey(now);

  let spentUSD = 0;

  for (const { dirs, pricing } of scanSources(input)) {
    const { months } = await collectMonthly(dirs, { pricing, since, store });
    spentUSD += (key && months.get(key)?.total.costUSD) || 0;
  }

  return buildBudget({ spentUSD, limitUSD: limit, forecast, now });
}

// The comparison for --compare, and the models its previous period priced at $0.
interface Compared {
  report: CompareReport;
  unpriced: Unpriced[];
}

/**
 * Scan the period before the report's and set it against the totals the
 * report already has, so the current figures match the report above them.
 * Usage in the previous period that no pricing file prices counts as unpriced.
 */
async function collectCompare(
  sources: Source[],
  {
    current,
    periods,
    byModel,
    store,
  }: { current: AggregateResult[]; periods: { current: Period; previous: Period }; byModel: boolean; store: StoreMode },
): Promise<Compared> {
  const scans = [];

  for (const { dirs, pricing, pricingFile } of sources) {
    scans.push({
      pricingFile,
      result: await collectUsage(dirs, { pricing, ...periods.previous, store }, byModel ? "model" : null),
    });
  }

  return {
    report: {
      current: periodUsage(periods.current, current),
      previous: periodUsage(
        periods.previous,
        scans.map(({ result }) => result),
      ),
      byModel,
    },
    unpriced: scans.map(unpricedOf),
  };
}

/**
 * Build the dashboard data from the same profiles, directories, pricing and
 * store the other modes use. `unpriced` names the models each pricing file lacks.
 */
async function collectDashboardData({
  profiles,
  flags,
  providerFlag,
  regionFlag,
  settings,
  since,
  store,
}: {
  profiles: Profile[] | null;
  flags: { dir?: string; pricing?: string };
  providerFlag: Provider | null;
  regionFlag: string | null;
  settings: SourceFlags["settings"];
  since: Date | null;
  store: StoreMode;
}) {
  const sources: DashboardSource[] = [];
  const parse = emptyParseStats();

  if (profiles) {
    for (const profile of profiles) {
      const { provider, region, pricingFile, pricing } = resolveSource({
        profile,
        pricingFlag: flags.pricing,
        providerFlag,
        regionFlag,
        settings,
      });

      const dirs = [profile.projectsDir];

      sources.push({
        name: profile.name,
        provider,
        region,
        pricingFile,
        pricing,
        dirs,
        events: await readEvents(dirs, store, parse),
      });
    }
  } else {
    const { provider, region, pricingFile, pricing } = resolveSource({
      profile: null,
      pricingFlag: flags.pricing,
      providerFlag,
      regionFlag,
      settings,
    });

    const dirs = resolveTranscriptDirs(flags.dir);

    sources.push({
      name: "default",
      provider,
      region,
      pricingFile,
      pricing,
      dirs,
      events: await readEvents(dirs, store, parse),
    });
  }

  const data = collectDashboard(sources, { since });

  // The dashboard merges its profiles' unknown models, so each pricing file
  // gets the ones it lacks. A model that two files lack is listed for both.
  const unpriced = sources.map(({ pricingFile, pricing }) => ({
    pricingFile,
    models: data.warnings.unknownModels.filter((model) => priceForModel(pricing, model)._unknown),
  }));

  return { data, unpriced, parse };
}

function print(text: string) {
  process.stdout.write(`${text}\n`);
}

// The models a scan priced at $0 and the pricing file that lacks them.
function unpricedOf({ pricingFile, result }: { pricingFile: string; result: PricingSummary }): Unpriced {
  return { pricingFile, models: result.unknownModels };
}

/**
 * Warn on stderr about models priced at $0, transcript lines that could not
 * be read and a month's spend over the budget. Returns the exit status: 1
 * when `strict` is set and there is any of the three, otherwise 0. A forecast
 * above the budget only warns, because the budget is not exceeded yet. `notes`
 * are further warnings that never fail the run.
 */
function reportWarnings(
  entries: Unpriced[],
  scans: ParseStats[],
  strict: boolean,
  budget: BudgetReport | null,
  notes: string[] = [],
) {
  const skipped = skippedMessage(scans, { strict });

  const problems = [
    ...unpricedMessages(entries, { strict }),
    ...(skipped ? [skipped] : []),
    ...overBudgetMessages(budget, { strict }),
  ];

  for (const line of [...problems, ...notes, ...paceMessages(budget)]) console.error(line);
  return strict && problems.length ? 1 : 0;
}

export async function run(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      backup: { type: "string" },
      budget: { type: "string" },
      "by-day": { type: "boolean", default: false },
      "by-model": { type: "boolean", default: false },
      "by-month": { type: "boolean", default: false },
      "by-project": { type: "boolean", default: false },
      compare: { type: "string" },
      csv: { type: "boolean", default: false },
      dashboard: { type: "boolean", default: false },
      dir: { type: "string" },
      forecast: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      json: { type: "boolean", default: false },
      monthly: { type: "boolean", default: false },
      "no-cache": { type: "boolean", default: false },
      out: { type: "string" },
      pricing: { type: "string" },
      provider: { type: "string" },
      "rebuild-cache": { type: "boolean", default: false },
      region: { type: "string" },
      since: { type: "string" },
      strict: { type: "boolean", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(HELP);
    return 0;
  }

  if (values.backup != null) {
    const conflict = Object.entries(values).find(
      ([flag, value]) => flag !== "backup" && value != null && value !== false,
    );

    if (conflict) throw new Error(`use either --backup or --${conflict[0]}, not both.`);
    if (values.backup.trim() === "") throw new Error("--backup needs a folder path.");

    const { dir, files } = backupStore(loadSettings().storeDir, path.resolve(expandHome(values.backup)));

    print(`Backed up ${files.length} usage store ${files.length === 1 ? "file" : "files"} to ${dir}`);
    return 0;
  }

  if (values.monthly && values.since != null) {
    throw new Error("use either --monthly or --since, not both.");
  }

  if (values.monthly && values["by-month"]) {
    throw new Error("use either --monthly or --by-month, not both.");
  }

  const groupings = (["by-model", "by-project", "by-day", "by-month"] as const).filter((flag) => values[flag]);

  if (groupings.length > 1) {
    const [first, second] = groupings;
    const hint =
      second === "by-month" && first === "by-model" ? " --by-month already breaks each month down per model." : "";

    throw new Error(`use either --${first} or --${second}, not both.${hint}`);
  }

  if (values.csv && values.json) {
    throw new Error("use either --csv or --json, not both.");
  }

  if (values["no-cache"] && values["rebuild-cache"]) {
    throw new Error("use either --no-cache or --rebuild-cache, not both.");
  }

  if (values.compare != null) {
    parseCompare(values.compare, "--compare");

    if (values["by-month"]) {
      throw new Error("use either --compare or --by-month, not both. --by-month already lists every month.");
    }

    for (const flag of ["by-project", "by-day"] as const) {
      if (values[flag]) throw new Error(`use either --compare or --${flag}, not both. --compare reads per model.`);
    }

    if (values.csv) {
      throw new Error("use either --compare or --csv, not both. A CSV table has no place for the comparison.");
    }
  }

  if (values.dashboard) {
    const conflicts = ["json", "csv", "by-model", "by-project", "by-day", "by-month", "monthly", "compare"] as const;

    for (const flag of conflicts) {
      if (values[flag]) {
        throw new Error(`use either --dashboard or --${flag}, not both.`);
      }
    }

    if (values.out != null && values.out.trim() === "") {
      throw new Error("--out needs a file path.");
    }
  } else if (values.out != null) {
    throw new Error("--out needs --dashboard.");
  }

  const groupBy: Grouping | null = values["by-model"]
    ? "model"
    : values["by-project"]
      ? "project"
      : values["by-day"]
        ? "day"
        : null;

  const byModel = groupBy === "model";
  const byMonth = values["by-month"];
  const now = new Date();
  const since = values.monthly ? startOfMonth(now) : parseSince(values.since, now);

  // The period before the report's, which --compare scans after the report.
  let previous: Period | null = null;

  if (values.compare != null) {
    if (!since) throw new Error("--compare needs --since or --monthly to say which period to compare.");
    previous = previousPeriod(since, now);
  }

  const providerFlag = values.provider != null ? validateProvider(values.provider, "--provider") : null;
  const regionFlag = values.region != null ? validateRegion(values.region, "--region") : null;
  const limit = values.budget != null ? parseBudget(values.budget, "--budget") : null;
  const settings = loadSettings();
  const profiles = values.dir ? null : loadProfiles();

  const store: StoreMode = {
    storeDir: values["no-cache"] ? null : settings.storeDir,
    rebuild: values["rebuild-cache"],
  };

  // The flag beats the setting. The month is read before the report, so JSON can carry it.
  const budgetLimit = limit ?? settings.budget;

  const budget =
    budgetLimit != null || values.forecast
      ? await collectBudget(
          { profiles, dir: values.dir, pricingFlag: values.pricing, providerFlag, regionFlag, settings },
          { limit: budgetLimit, forecast: values.forecast, store },
        )
      : null;

  // That read rewrote the store when --rebuild-cache asked for it, so the report reads it as it is.
  const reportStore: StoreMode = budget ? { ...store, rebuild: false } : store;

  // A text report is followed by the compare and budget blocks. A JSON report has them inside.
  // CSV has neither, and over a budget it still warns on stderr.
  const printBudget = () => {
    if (budget && !values.json && !values.csv) print(budgetLines(budget).join("\n"));
  };

  const printCompare = (compared: Compared | null) => {
    if (compared && !values.json && !values.csv) print(compareLines(compared.report).join("\n"));
  };

  if (values.dashboard) {
    const { data, unpriced, parse } = await collectDashboardData({
      profiles,
      flags: values,
      providerFlag,
      regionFlag,
      settings,
      since,
      store: reportStore,
    });

    const file = values.out
      ? path.resolve(expandHome(values.out))
      : path.join(settings.storeDir, DEFAULT_DASHBOARD_NAME);

    const html = await renderDashboard(data);

    try {
      writeDashboardFile(file, html);
    } catch (error) {
      throw new Error(
        `cannot write the dashboard to ${file}: ${errorMessage(error)}. Pass --out <path> to write it elsewhere.`,
      );
    }

    print(`Dashboard written to ${file}`);
    print(`Open in your browser: ${fileLink(file)}`);
    print(dim(summarizeDashboard(data)));

    const tokens = summarizeTokens(data);
    if (tokens) print(dim(tokens));

    printBudget();
    return reportWarnings(unpriced, [parse], values.strict, budget);
  }

  const sourceFlags = { pricingFlag: values.pricing, providerFlag, regionFlag, settings };
  const scanOf = (pricing: PricingTable): Scan => ({ pricing, since, store: reportStore });

  // The report scan has rebuilt the store when --rebuild-cache asked for it.
  const compareWith = async (current: AggregateResult[]): Promise<Compared | null> =>
    since && previous
      ? collectCompare(scanSources({ profiles, dir: values.dir, ...sourceFlags }), {
          current,
          periods: { current: { since, until: now }, previous },
          byModel,
          store: { ...reportStore, rebuild: false },
        })
      : null;

  // A table and a JSON report carry these notes themselves. A CSV report cannot, so it warns on stderr.
  const notesFor = (scans: Parameters<typeof csvNotes>[0]) => (values.csv ? csvNotes(scans) : []);

  if (profiles) {
    const options = { since, json: values.json, csv: values.csv, budget };

    if (byMonth) {
      const reports = await collectProfileReports(profiles, sourceFlags, (dirs, pricing) =>
        collectMonthly(dirs, scanOf(pricing)),
      );

      print(renderProfileReports({ byMonth: true, reports }, options));
      printBudget();

      return reportWarnings(
        reports.map(unpricedOf),
        reports.map((report) => report.result.parse),
        values.strict,
        budget,
        notesFor(reports),
      );
    }

    const reports = await collectProfileReports(profiles, sourceFlags, (dirs, pricing) =>
      collectUsage(dirs, scanOf(pricing), groupBy),
    );

    const compared = await compareWith(reports.map((report) => report.result));

    print(renderProfileReports({ byMonth: false, groupBy, reports }, { ...options, compare: compared?.report }));
    printCompare(compared);
    printBudget();

    return reportWarnings(
      [...reports.map(unpricedOf), ...(compared?.unpriced ?? [])],
      reports.map((report) => report.result.parse),
      values.strict,
      budget,
      notesFor(reports),
    );
  }

  const { provider, region, pricingFile, pricing } = resolveSource({ profile: null, ...sourceFlags });
  const dirs = resolveTranscriptDirs(values.dir);
  const origin = { provider, region, pricingFile, since, json: values.json, csv: values.csv, budget };

  if (byMonth) {
    const result = await collectMonthly(dirs, scanOf(pricing));

    print(renderMonthly(result, origin));
    printBudget();

    return reportWarnings(
      [unpricedOf({ pricingFile, result })],
      [result.parse],
      values.strict,
      budget,
      notesFor([{ region, result }]),
    );
  }

  const result = await collectUsage(dirs, scanOf(pricing), groupBy);
  const compared = await compareWith([result]);

  print(renderUsage(result, { ...origin, groupBy, compare: compared?.report ?? null }));
  printCompare(compared);
  printBudget();

  return reportWarnings(
    [unpricedOf({ pricingFile, result }), ...(compared?.unpriced ?? [])],
    [result.parse],
    values.strict,
    budget,
    notesFor([{ region, result }]),
  );
}
