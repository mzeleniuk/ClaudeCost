import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";

import { aggregate } from "../src/aggregate.ts";
import { run } from "../src/cli.ts";
import { emptyParseStats } from "../src/parse.ts";
import { labelProjects, projectFolderOf } from "../src/projectGroups.ts";
import { csvNotes, renderMonthlyCsv, renderProfilesCsv, renderUsageCsv } from "../src/report/csv.ts";
import { renderJson } from "../src/report/json.ts";
import { notInRegionMessages } from "../src/report/unpriced.ts";
import { renderProfileReports } from "../src/report/profiles.ts";
import { renderTable } from "../src/report/table.ts";
import type { AggregateResult, MonthlyResult, Profile, Totals, UsageEvent } from "../src/types.ts";

const BIN = path.join(import.meta.dirname, "..", "bin", "claude-cost.ts");
const plain = (text: string) => stripVTControlCharacters(text);

const totals = (messages: number, costUSD: number, inputTokens = 0): Totals => ({
  inputTokens,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  costUSD,
  messages,
});

const result = (groups: [string, Totals][], skippedUndated = 0): AggregateResult => ({
  groups: new Map(groups),
  skippedUndated,
  total: totals(
    groups.reduce((n, [, t]) => n + t.messages, 0),
    groups.reduce((n, [, t]) => n + t.costUSD, 0),
  ),
  notInRegion: [],
  unknownModels: [],
  archivedTranscripts: 0,
  parse: emptyParseStats(),
});

const PRICING = { m: { input: 1, output: 2, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0 } };

const event = (file: string, ts: string | null): UsageEvent => ({
  file,
  ts: ts ? new Date(ts) : null,
  model: "m",
  messageId: null,
  requestId: null,
  usage: { input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0, hasCacheBreakdown: false },
});

test("aggregate groups by local day and counts undated events", async () => {
  const events = [
    event("a.jsonl", "2026-09-15T12:00:00"),
    event("a.jsonl", "2026-09-15T18:00:00"),
    event("a.jsonl", "2026-09-16T12:00:00"),
    event("a.jsonl", null),
  ];

  const { groups, skippedUndated, total } = await aggregate(events, { pricing: PRICING, groupBy: "day" });

  assert.deepEqual(
    [...groups].map(([day, t]) => [day, t.messages, t.costUSD]),
    [
      ["2026-09-15", 2, 2],
      ["2026-09-16", 1, 1],
    ],
  );
  assert.equal(skippedUndated, 1);
  assert.equal(total.messages, 3, "an undated event is not in the total");
});

test("aggregate leaves skippedUndated at 0 for the other groupings", async () => {
  const events = [event("a.jsonl", null)];

  assert.equal((await aggregate(events, { pricing: PRICING, groupBy: "model" })).skippedUndated, 0);
  assert.equal((await aggregate(events, { pricing: PRICING })).skippedUndated, 0);
});

test("aggregate groups by the project the caller names", async () => {
  const events = [event("x/1.jsonl", null), event("y/1.jsonl", null), event("x/2.jsonl", null)];

  const { groups } = await aggregate(events, {
    pricing: PRICING,
    groupBy: "project",
    projectOf: (e) => e.file.split("/")[0],
  });

  assert.deepEqual(
    [...groups].map(([name, t]) => [name, t.messages]),
    [
      ["x", 2],
      ["y", 1],
    ],
  );
});

test("aggregate refuses to group by project without a project function", async () => {
  await assert.rejects(aggregate([], { pricing: PRICING, groupBy: "project" }), /needs projectOf/);
});

test("projectFolderOf names the folder under the transcript directory", () => {
  const folderOf = projectFolderOf(["/home/me/.claude/projects"]);

  assert.equal(folderOf(event("/home/me/.claude/projects/-Users-me-app/s.jsonl", null)), "-Users-me-app");
  assert.equal(
    folderOf(event("/home/me/.claude/projects/-Users-me-app/s/subagents/agent-1.jsonl", null)),
    "-Users-me-app",
  );
});

test("labelProjects names projects like the dashboard and keeps same-label folders apart", () => {
  const labels = (folder: string) => ({ label: folder.endsWith("app") ? "app" : folder, folder, path: null });

  const named = labelProjects(
    new Map([
      ["-a-app", totals(1, 1)],
      ["-b-app", totals(2, 2)],
      ["-c-tool", totals(3, 3)],
    ]),
    labels,
  );

  assert.deepEqual([...named.keys()], ["app (-a-app)", "app (-b-app)", "-c-tool"]);
  assert.equal(named.get("app (-b-app)")?.messages, 2);
});

test("CSV has a header, one row per group and no total row", () => {
  const csv = renderUsageCsv(
    result([
      ["opus", totals(2, 1.5, 100)],
      ["haiku", totals(1, 0.25)],
    ]),
    { groupBy: "model" },
  );

  assert.equal(
    csv,
    [
      "model,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,messages,cost_usd",
      "opus,100,0,0,0,2,1.5",
      "haiku,0,0,0,0,1,0.25",
    ].join("\n"),
  );
});

test("CSV names the first column after the grouping and lists days oldest first", () => {
  const csv = renderUsageCsv(
    result([
      ["2026-09-16", totals(1, 1)],
      ["2026-09-15", totals(1, 2)],
    ]),
    { groupBy: "day" },
  );

  assert.deepEqual(
    csv.split("\n").map((line) => line.split(",")[0]),
    ["day", "2026-09-15", "2026-09-16"],
  );
});

test("CSV without a grouping is one row for all models", () => {
  const csv = renderUsageCsv(result([]), { groupBy: null });

  assert.deepEqual(
    csv.split("\n").map((line) => line.split(",")[0]),
    ["model", "all models"],
  );
});

test("CSV quotes fields with commas, quotes and line breaks", () => {
  const csv = renderUsageCsv(result([['a,"b"\nc', totals(1, 1)]]), { groupBy: "project" });
  assert.ok(csv.includes('"a,""b""\nc",0,0,0,0,1,1'));
});

test("CSV neutralizes a project name a spreadsheet would read as a formula", () => {
  for (const name of ["=SUM(A1)", "+1", "-1", "@cmd", "\tx"]) {
    const row = renderUsageCsv(result([[name, totals(1, 1)]]), { groupBy: "project" }).split("\n")[1];
    assert.ok(row.startsWith(`'${name},`), `${JSON.stringify(name)} became ${JSON.stringify(row)}`);
  }
});

test("monthly CSV has one row per month and model", () => {
  const month = (models: [string, Totals][]): MonthlyResult["months"] extends Map<string, infer M> ? M : never => ({
    models: new Map(models),
    total: totals(1, 1),
  });

  const csv = renderMonthlyCsv({
    ...result([]),
    skippedUndated: 0,
    months: new Map([
      ["2026-10", month([["a", totals(1, 4)]])],
      [
        "2026-09",
        month([
          ["a", totals(1, 1)],
          ["b", totals(1, 2)],
        ]),
      ],
    ]),
  });

  assert.deepEqual(
    csv.split("\n").map((line) => line.split(",").slice(0, 2).join(",")),
    ["month,model", "2026-09,b", "2026-09,a", "2026-10,a"],
  );
});

test("the table labels its first column by grouping and orders days oldest first", () => {
  const text = plain(
    renderTable(
      result(
        [
          ["2026-09-16", totals(1, 5)],
          ["2026-09-15", totals(1, 1)],
        ],
        2,
      ),
      {
        groupBy: "day",
        since: null,
        showNote: false,
      },
    ),
  );

  assert.match(text, /^ {5}day +input/m);
  assert.ok(text.indexOf("2026-09-15") < text.indexOf("2026-09-16"));
  assert.match(text, /Skipped 2 message\(s\) without a timestamp/);
});

test("the JSON report keys groups by grouping and reports skipped undated events for days", () => {
  const grouped = result([["alpha", totals(1, 1)]], 3);
  const byProject = JSON.parse(renderJson(grouped, { groupBy: "project", since: null }));
  const byDay = JSON.parse(renderJson(grouped, { groupBy: "day", since: null }));

  assert.equal(byProject.groupedBy, "project");
  assert.equal(byProject.byProject.alpha.messages, 1);
  assert.equal("skippedUndated" in byProject, false);
  assert.equal(byDay.groupedBy, "day");
  assert.equal(byDay.byDay.alpha.messages, 1);
  assert.equal(byDay.skippedUndated, 3);
  assert.equal("byModel" in byDay, false);
});

const profile = (name: string): Profile => ({
  name,
  dir: `/home/${name}`,
  configuredDir: `~/.${name}`,
  projectsDir: `/home/${name}/projects`,
  pricing: null,
  provider: null,
  region: null,
});

const profileReport = <R>(name: string, scan: R) => ({
  profile: profile(name),
  provider: "vertex" as const,
  region: "global",
  pricingFile: "pricing.config.json",
  result: scan,
});

test("profiles CSV puts the profile first and has no row for the total across profiles", () => {
  const reports = [
    profileReport(
      "work",
      result([
        ["a", totals(1, 1)],
        ["b", totals(1, 3)],
      ]),
    ),
    profileReport("home", result([["a", totals(1, 2)]])),
  ];

  const csv = renderProfilesCsv({ byMonth: false, groupBy: "project", reports });

  assert.deepEqual(
    csv.split("\n").map((row) => row.split(",").slice(0, 2).join()),
    ["profile,project", "work,b", "work,a", "home,a"],
  );
});

test("profiles CSV with --by-month has the profile, month and model", () => {
  const month = { models: new Map([["a", totals(1, 1)]]), total: totals(1, 1) };
  const scan: MonthlyResult = { ...result([]), months: new Map([["2026-09", month]]) };
  const csv = renderProfilesCsv({ byMonth: true, reports: [profileReport("work", scan)] });

  assert.deepEqual(
    csv.split("\n").map((row) => row.split(",").slice(0, 3).join()),
    ["profile,month,model", "work,2026-09,a"],
  );
});

test("renderProfileReports prints CSV and sums skipped undated events for days in JSON", () => {
  const reports = [
    profileReport("work", result([["2026-09-15", totals(1, 1)]], 2)),
    profileReport("home", result([["2026-09-16", totals(1, 2)]], 3)),
  ];

  const input = { byMonth: false, groupBy: "day", reports } as const;
  const options = { since: null, json: false };

  assert.equal(renderProfileReports(input, { ...options, csv: true }), renderProfilesCsv(input));

  const json = JSON.parse(renderProfileReports(input, { ...options, json: true }));

  assert.equal(json.groupedBy, "day");
  assert.equal(json.skippedUndated, 5);
  assert.deepEqual(Object.keys(json.profiles[0].byDay), ["2026-09-15"]);

  const flat = JSON.parse(renderProfileReports({ ...input, groupBy: null }, { ...options, json: true }));

  assert.equal("skippedUndated" in flat, false);
});

test("rejects two groupings together", async () => {
  const pairs = [
    [["--by-model", "--by-project"], /use either --by-model or --by-project, not both/],
    [["--by-model", "--by-day"], /use either --by-model or --by-day, not both/],
    [["--by-project", "--by-day"], /use either --by-project or --by-day, not both/],
    [["--by-project", "--by-month"], /use either --by-project or --by-month, not both/],
    [["--by-day", "--by-month"], /use either --by-day or --by-month, not both/],
  ] as const;

  for (const [flags, message] of pairs) await assert.rejects(run([...flags]), message, flags.join(" "));
});

test("rejects --csv with --json, --dashboard and --compare", async () => {
  await assert.rejects(run(["--csv", "--json"]), /use either --csv or --json, not both/);
  await assert.rejects(run(["--dashboard", "--csv"]), /use either --dashboard or --csv, not both/);
  await assert.rejects(run(["--since", "7d", "--compare", "previous", "--csv"]), /use either --compare or --csv/);
});

test("rejects --compare with --by-project and --by-day", async () => {
  for (const flag of ["--by-project", "--by-day"]) {
    await assert.rejects(
      run(["--since", "7d", "--compare", "previous", flag]),
      new RegExp(`use either --compare or ${flag}, not both`),
    );
  }
});

test("rejects --dashboard with --by-project and --by-day", async () => {
  for (const flag of ["--by-project", "--by-day"]) {
    await assert.rejects(run(["--dashboard", flag]), new RegExp(`use either --dashboard or ${flag}, not both`));
  }
});

/**
 * Two projects on three days, priced at $1 per 1M input tokens:
 *   alpha: 2026-09-15 $1 and $2, 2026-09-16 $1. One more message without a timestamp, $1.
 *   =SUM-evil: 2026-09-17 $1.
 *   beta,x: 2026-09-16 $2.
 * With `thisMonth`, a $5 message at the time of the run, so this month is over a $1 budget.
 */
function setup({ thisMonth = false, model = "claude-test-a" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-outputs-"));
  const projects = path.join(root, "projects");

  const line = (timestamp: string | null, id: string, millions: number) =>
    JSON.stringify({
      timestamp,
      requestId: id,
      message: { id, model, usage: { input_tokens: millions * 1_000_000, output_tokens: 0 } },
    });

  const files: Record<string, string[]> = {
    "-tmp-alpha": [
      line("2026-09-15T12:00:00.000", "a1", 1),
      line("2026-09-15T13:00:00.000", "a2", 2),
      line("2026-09-16T12:00:00.000", "a3", 1),
      line(null, "u1", 1),
    ],
    "=SUM-evil": [line("2026-09-17T12:00:00.000", "c1", 1)],
    "-tmp-beta,x": [line("2026-09-16T12:00:00.000", "b1", 2)],
  };

  if (thisMonth) files["-tmp-now"] = [line(new Date().toISOString(), "n1", 5)];

  for (const [folder, lines] of Object.entries(files)) {
    fs.mkdirSync(path.join(projects, folder), { recursive: true });
    fs.writeFileSync(path.join(projects, folder, "s.jsonl"), lines.join("\n"));
  }

  const pricing = path.join(root, "pricing.json");
  const zero = { cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0 };

  fs.writeFileSync(pricing, JSON.stringify({ [model]: { ...zero, input: 1, output: 0 } }));
  return { projects, pricing };
}

async function cli(args: string[], options?: { thisMonth?: boolean; model?: string }) {
  const { projects, pricing } = setup(options);

  const { stdout, stderr } = await promisify(execFile)(process.execPath, [
    BIN,
    "--dir",
    projects,
    "--pricing",
    pricing,
    "--provider",
    "vertex",
    "--region",
    "global",
    "--no-cache",
    ...args,
  ]);

  return { stdout, stderr };
}

test("--by-project --csv lists projects by cost and quotes a name with a comma", async () => {
  const { stdout, stderr } = await cli(["--by-project", "--csv"]);

  assert.deepEqual(
    stdout
      .trimEnd()
      .split("\n")
      .map((row) => row.split(",").slice(0, 1).join())
      .slice(0, 2),
    ["project", "alpha"],
  );
  assert.ok(stdout.includes('\n"beta,x",2000000,'), stdout);
  assert.ok(stdout.includes("\n'=SUM-evil,"), "a formula-like name is neutralized");
  assert.equal(stderr, "");
});

test("--by-project prints one row per project and the totals add up", async () => {
  const text = plain((await cli(["--by-project"])).stdout);

  assert.match(text, /^ {5}project +input/m);
  assert.match(text, /^ {5}alpha .* 4 +\$5\.00/m);
  assert.match(text, /^ {5}beta,x .* 1 +\$2\.00/m);
  assert.match(text, /^ {5}total .* 6 +\$8\.00$/m);
});

test("--by-day --csv has a row per local day and warns about undated messages on stderr", async () => {
  const { stdout, stderr } = await cli(["--by-day", "--csv"]);

  assert.deepEqual(
    stdout
      .trimEnd()
      .split("\n")
      .map((row) => row.split(","))
      .map((cells) => [cells[0], cells.at(-1)]),
    [
      ["day", "cost_usd"],
      ["2026-09-15", "3"],
      ["2026-09-16", "3"],
      ["2026-09-17", "1"],
    ],
  );
  assert.match(stderr, /^claude-cost: warning: 1 message\(s\) without a timestamp are not in the CSV rows/);
});

test("--by-day --json reports days and the skipped count, and stays valid JSON", async () => {
  const { stdout } = await cli(["--by-day", "--json"]);
  const report = JSON.parse(stdout);

  assert.equal(report.groupedBy, "day");
  assert.deepEqual(Object.keys(report.byDay), ["2026-09-15", "2026-09-16", "2026-09-17"]);
  assert.equal(report.skippedUndated, 1);
  assert.equal(report.total.costUSD, 7);
});

test("--csv with no grouping prints one row, and --by-month --csv one row per month and model", async () => {
  const flat = (await cli(["--csv"])).stdout.trimEnd().split("\n");

  assert.equal(flat.length, 2);
  assert.ok(flat[1].startsWith("all models,"));

  const monthly = (await cli(["--by-month", "--csv"])).stdout.trimEnd().split("\n");

  assert.equal(monthly[0].split(",").slice(0, 2).join(), "month,model");
  assert.equal(monthly[1].split(",").slice(0, 2).join(), "2026-09,claude-test-a");
});

test("--csv keeps the budget block off stdout and still warns on stderr", async () => {
  const { stdout, stderr } = await cli(["--by-day", "--csv", "--budget", "1"], { thisMonth: true });

  assert.ok(stdout.startsWith("day,"), stdout);
  assert.ok(!stdout.includes("Spent"), "no budget block in the CSV");
  assert.match(stderr, /over the \$1\.00 budget/);
});

test("notInRegionMessages gives each region one line and merges repeated models", () => {
  assert.deepEqual(notInRegionMessages([{ region: "us-east5", models: [] }]), []);

  assert.deepEqual(
    notInRegionMessages([
      { region: "us-east5", models: ["claude-opus-5-5"] },
      { region: "us-east5", models: ["claude-opus-5-5", "claude-haiku-5-5"] },
      { region: "global", models: ["claude-sonnet-4-5"] },
    ]),
    [
      "claude-cost: warning: not offered at the us-east5 endpoint, priced at us-east5 rates anyway, so check your region setting: claude-opus-5-5, claude-haiku-5-5",
      "claude-cost: warning: not offered at the global endpoint, priced at global rates anyway, so check your region setting: claude-sonnet-4-5",
    ],
  );
});

test("--csv warns on stderr about models the endpoint does not offer, and a table does not", async () => {
  const options = { model: "claude-opus-5-5" };
  const csv = await cli(["--region", "us-east5", "--by-day", "--csv"], options);

  assert.ok(csv.stdout.startsWith("day,"), csv.stdout);
  assert.match(csv.stderr, /^claude-cost: warning: not offered at the us-east5 endpoint, .*: claude-opus-5-5$/m);

  // The table lists the models itself, so stderr has nothing to add.
  const table = await cli(["--region", "us-east5", "--by-day"], options);

  assert.match(plain(table.stdout), /Not offered at the us-east5 endpoint/);
  assert.doesNotMatch(table.stderr, /not offered/);

  // A listed model at the global endpoint is offered, so there is nothing to warn about.
  assert.doesNotMatch((await cli(["--by-day", "--csv"], options)).stderr, /not offered/);
});

test("csvNotes is empty when nothing was left out, kept from deleted files or priced at the wrong endpoint", () => {
  assert.deepEqual(csvNotes([{ region: "global", result: result([["a", totals(1, 1)]]) }]), []);
});

test("csvNotes adds up deleted transcripts and undated messages across scans", () => {
  const scan = (archivedTranscripts: number, skippedUndated: number) => ({
    region: "global",
    result: { ...result([["a", totals(1, 1)]], skippedUndated), archivedTranscripts },
  });

  assert.deepEqual(csvNotes([scan(2, 1), scan(3, 4)]), [
    "claude-cost: warning: the CSV rows include usage from 5 deleted transcript(s) kept in the usage store.",
    "claude-cost: warning: 5 message(s) without a timestamp are not in the CSV rows or in any total.",
  ]);
});

test("csvNotes lists the endpoint warning first, then deleted transcripts, then undated messages", () => {
  const scan = { ...result([["a", totals(1, 1)]], 1), archivedTranscripts: 1, notInRegion: ["claude-opus-5-5"] };
  const notes = csvNotes([{ region: "us-east5", result: scan }]);

  assert.equal(notes.length, 3);
  assert.match(notes[0], /not offered at the us-east5 endpoint/);
  assert.match(notes[1], /1 deleted transcript\(s\)/);
  assert.match(notes[2], /1 message\(s\) without a timestamp/);
});
