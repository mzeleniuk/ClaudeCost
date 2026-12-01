// Shared contracts for parsing, pricing, storage, reports and the dashboard.

import type { Provider } from "./providers.ts";

/**
 * Token counts for one request, normalized from Anthropic's usage object.
 * `cacheWrite5m` and `cacheWrite1h` are null when the transcript has no
 * per-TTL breakdown, and `cacheWrite` holds the flat count instead.
 */
export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite5m?: number | null;
  cacheWrite1h?: number | null;
  hasCacheBreakdown: boolean;
  // The request ran in fast mode, which costs more per token.
  fast?: boolean;
  // Inference was pinned to the US with inference_geo, which costs more per token.
  usGeo?: boolean;
  // Web searches the request made, which are charged on top of the tokens.
  webSearches?: number;
}

// The four token counts that make up a request's total.
export type TokenCounts = Pick<Usage, "input" | "output" | "cacheWrite" | "cacheRead">;

// One billable request read from a transcript.
export interface UsageEvent {
  ts: Date | null;
  model: string;
  usage: Usage;
  messageId: string | null;
  requestId: string | null;
  file: string;
  archived?: boolean;
}

// Provider usage fields kept in the store; additional fields survive compaction.
export interface RawUsage extends Record<string, unknown> {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
  };
  iterations?: unknown[];
  speed?: string;
  inference_geo?: string;
  server_tool_use?: { web_search_requests?: number } & Record<string, unknown>;
}

/**
 * The fields pricing reads from one transcript line, kept as written. The
 * usage store saves these, so a parser fix also applies to stored history.
 * It drops zero and empty fields from `usage` and keeps one record per
 * message, see compactRecords in store.ts.
 */
export interface UsageRecord {
  ts: string | number | null;
  id: string | null;
  requestId: string | null;
  model: string | null;
  usage: RawUsage;
}

/**
 * What the usage store keeps for one transcript. `offset` is the byte offset
 * just past the last complete line read, and `check` is a hash of the bytes
 * before it, used to confirm the file was appended to and not rewritten.
 */
export interface StoreEntry {
  size: number;
  mtimeMs: number;
  offset: number;
  check: string;
  records: UsageRecord[];
  skipped?: ParseStats;
  deletedAt?: string;
}

/**
 * What a scan could not read. `lines` counts the lines that contain the
 * literal "usage" key. The other counts are lines the parser dropped, and
 * `example` says where and why the first one failed.
 */
export interface ParseStats {
  lines: number;
  invalidJson: number;
  noUsage: number;
  badTokenCounts: number;
  example: string | null;
}

// USD per 1,000,000 tokens.
export interface Rates {
  input: number;
  output: number;
  cacheWrite: number;
  cacheWrite1h: number;
  cacheRead: number;
}

/**
 * A pricing table entry. Prompts over `longContext.threshold` tokens are
 * billed at the `longContext` rates. `_unknown` marks the $0 placeholder for
 * unlisted models, and `_notInRegion` marks models the endpoint does not list.
 * `_surcharges` marks entries priced for the Claude API, where fast mode,
 * US-only inference and web searches add to the token rates. `_fast` marks
 * the models that have fast mode there.
 */
export type Price = Rates & {
  _fast?: true;
  _notInRegion?: true;
  _surcharges?: true;
  _unknown?: true;
  longContext?: Rates & { threshold: number };
};

export interface PricingTable {
  [x: string]: Price;
}

export interface Totals {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  costUSD: number;
  messages: number;
}

/**
 * What the Claude API charged beyond the token rates, in a scan. Each `usd`
 * is the extra cost that one charge added, so the base cost plus the three
 * of them is the total. A message with more than one charge counts toward
 * each. `fastWithoutMode` lists models that a transcript marked fast but
 * that have no fast mode, so they were priced at the standard rate.
 */
export interface Surcharges {
  fast: { messages: number; usd: number };
  fastWithoutMode: string[];
  usGeo: { messages: number; usd: number };
  webSearch: { searches: number; usd: number };
}

export interface PricingSummary {
  archivedTranscripts: number;
  notInRegion: string[];
  parse: ParseStats;
  surcharges?: Surcharges;
  total: Totals;
  unknownModels: string[];
}

// What a report breaks its totals down by. null reports one total.
export type Grouping = "model" | "project" | "day";

/**
 * Result of `aggregate`. `groups` is keyed by model name, project label or
 * local "YYYY-MM-DD" day, and is empty unless the report was grouped.
 * `skippedUndated` counts the events grouping by day left out because they
 * have no timestamp. It is 0 for every other grouping.
 */
export type AggregateResult = PricingSummary & { groups: Map<string, Totals>; skippedUndated: number };

export interface MonthTotals {
  models: Map<string, Totals>;
  total: Totals;
}

// Result of `aggregateByMonth`. `months` is keyed by local "YYYY-MM".
export type MonthlyResult = PricingSummary & { months: Map<string, MonthTotals>; skippedUndated: number };

/**
 * This month's spend for --budget and --forecast. `month` is a local
 * "YYYY-MM" key. `limitUSD` is null when only --forecast was given.
 * `forecast` is null unless --forecast was given, and its `projectedUSD` is
 * null during the first day of the month, when the run rate says too little.
 */
export interface BudgetReport {
  forecast: { projectedUSD: number | null } | null;
  limitUSD: number | null;
  month: string;
  spentUSD: number;
}

// A stretch of time. `since` is inclusive and `until` is exclusive.
export interface Period {
  since: Date;
  until: Date;
}

/**
 * Usage in one period. `groups` is keyed by model and is empty unless the
 * report was grouped by model.
 */
export interface PeriodUsage extends Period {
  groups: Map<string, Totals>;
  total: Totals;
}

/**
 * --compare previous: the report's period and the period before it. `current`
 * ends when the run started.
 */
export interface CompareReport {
  byModel: boolean;
  current: PeriodUsage;
  previous: PeriodUsage;
}

export interface Profile {
  configuredDir: string;
  dir: string;
  name: string;
  pricing: string | null;
  projectsDir: string;
  provider: Provider | null;
  region: string | null;
}

export interface ReportOptions {
  pricingFile?: string;
  provider?: Provider;
  region?: string;
  showNote?: boolean;
  since: Date | null;
  subtitle?: string;
  title?: string;
}

/**
 * Usage summed per local day, hour, profile, model, project and agent kind,
 * stored as parallel arrays of equal length. `day` indexes
 * `DashboardData.days`, and `profile`, `model` and `project` index the
 * matching lists. `subagent` is 1 for subagent transcripts. `cost` is the
 * priced USD cost, and the four `cost*` columns after it split that cost by
 * kind of token. `uncachedCost` prices the same messages with every cache
 * read and write billed as plain input, so the difference is what caching
 * saved after the cache-write premium.
 */
export interface DashboardFacts {
  day: number[];
  hour: number[];
  profile: number[];
  model: number[];
  project: number[];
  subagent: number[];
  input: number[];
  output: number[];
  cacheWrite: number[];
  cacheRead: number[];
  cost: number[];
  costInput: number[];
  costOutput: number[];
  costCacheWrite: number[];
  costCacheRead: number[];
  uncachedCost: number[];
  messages: number[];
}

/**
 * One row per session, as parallel arrays. A session is a top-level
 * transcript plus its subagent transcripts. `firstDay` and `lastDay` index
 * `DashboardData.days`.
 */
export interface DashboardSessions {
  profile: number[];
  project: number[];
  firstDay: number[];
  lastDay: number[];
}

export interface DashboardProject {
  label: string;
  folder: string;
  path: string | null;
}

// Everything the HTML dashboard reads. Built by collectDashboard and embedded in the page as JSON.
export interface DashboardData {
  days: string[];
  facts: DashboardFacts;
  generatedAt: string;
  models: string[];
  profiles: { name: string; provider: Provider; region: string; pricingFile: string }[];
  projects: DashboardProject[];
  sessions: DashboardSessions;
  since: string | null;
  timezone: string;
  version: 1;
  warnings: {
    archivedTranscripts: number;
    notInRegion: string[];
    skippedUndated: number;
    // Claude API charges beyond the token rates. Left out when no message had one.
    surcharges?: Surcharges;
    unknownModels: string[];
  };
}
