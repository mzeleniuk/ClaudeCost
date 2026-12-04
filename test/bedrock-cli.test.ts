import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";

import { startOfMonth } from "../src/since.ts";

const ROOT = path.join(import.meta.dirname, "..");
const DAY_MS = 86_400_000;

const message = (id: string, timestamp: Date, inputTokens: number) =>
  JSON.stringify({
    type: "assistant",
    timestamp: timestamp.toISOString(),
    requestId: `r-${id}`,
    message: { id, model: "claude-test-a", usage: { input_tokens: inputTokens, output_tokens: 0 } },
  });

interface Entry {
  name: string;
  provider?: string;
  region?: string;
}

/**
 * Like provider-sources-cli.test.ts, this copies the program into a temporary
 * project root with its own settings and profiles, and runs the real binary.
 *
 * Three profiles, one per provider, each priced from a file that charges $10
 * per million input tokens:
 *   direct: the Claude API at global, $10 per transcript.
 *   vertex: Vertex AI at us, which adds 10%, so $11.
 *   aws: Amazon Bedrock at jp, which adds 10%, so $11. Vertex AI has no jp.
 * Every profile holds the same transcript, so a figure that is off says which
 * profile was priced with the wrong provider or region.
 *
 * `fixture` is "month" for a $10 message from this month and one from 2020, or
 * "weeks" for $10 this week, $20 the week before and $1,000 from 30 days ago.
 */
function setupProject(fixture: "month" | "weeks", entries: Entry[] = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-bedrock-"));

  for (const name of ["bin", "src", "package.json", "tsconfig.json"]) {
    fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
  }

  // Source runs build the dashboard page with Vite, a dev dependency.
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(root, "node_modules"), "junction");

  const zero = { output: 0, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0 };
  const pricing = path.join(root, "pricing.test.json");

  fs.writeFileSync(pricing, JSON.stringify({ "claude-test-a": { ...zero, input: 10 } }));

  const lines = (name: string) =>
    fixture === "month"
      ? [
          message(`${name}-month`, new Date(startOfMonth().getTime() + 1000), 1_000_000),
          message(`${name}-old`, new Date(2020, 2, 15, 12), 5_000_000),
        ]
      : [
          message(`${name}-week`, new Date(Date.now() - 2 * DAY_MS), 1_000_000),
          message(`${name}-previous`, new Date(Date.now() - 10 * DAY_MS), 2_000_000),
          message(`${name}-old`, new Date(Date.now() - 30 * DAY_MS), 100_000_000),
        ];

  const all: Entry[] = entries.length
    ? entries
    : [
        { name: "direct", provider: "anthropic" },
        { name: "vertex", provider: "vertex", region: "us" },
        { name: "aws", provider: "bedrock", region: "jp" },
      ];

  const profiles = all.map((entry) => {
    const dir = path.join(root, `config-${entry.name}`);

    fs.mkdirSync(path.join(dir, "projects", "proj"), { recursive: true });
    fs.writeFileSync(path.join(dir, "projects", "proj", "s.jsonl"), `${lines(entry.name).join("\n")}\n`);

    return { ...entry, dir, pricing };
  });

  fs.writeFileSync(path.join(root, "profiles.config.json"), JSON.stringify({ profiles }));

  // The settings' own provider and region apply to no profile above, since each names its own provider.
  fs.writeFileSync(
    path.join(root, "settings.config.json"),
    JSON.stringify({ provider: "vertex", region: "eu", storeDir: path.join(root, "data") }),
  );

  return root;
}

async function cli(root: string, args: string[]) {
  const bin = path.join(root, "bin", "claude-cost.ts");

  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [bin, "--no-cache", ...args]);
    return { code: 0, stdout: stripVTControlCharacters(stdout), stderr };
  } catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
    return { code, stdout: stripVTControlCharacters(stdout), stderr };
  }
}

// $10 for the Claude API, $11 for Vertex AI at us and $11 for Bedrock at jp.
const MONTH_TOTAL = 32;

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test("each profile is priced by its own provider, and Bedrock takes a geography Vertex AI lacks", async () => {
  const root = setupProject("month");

  try {
    const { code, stdout, stderr } = await cli(root, ["--json", "--monthly"]);
    const report = JSON.parse(stdout);

    assert.equal(code, 0, stderr);

    assert.deepEqual(
      report.profiles.map((p: { name: string; provider: string; region: string }) => [p.name, p.provider, p.region]),
      [
        ["direct", "anthropic", "global"],
        ["vertex", "vertex", "us"],
        ["aws", "bedrock", "jp"],
      ],
    );

    near(report.profiles[0].total.costUSD, 10);
    near(report.profiles[1].total.costUSD, 11);
    near(report.profiles[2].total.costUSD, 11);
    near(report.total.costUSD, MONTH_TOTAL);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--budget and --forecast add up all three providers", async () => {
  const root = setupProject("month");

  try {
    const budget = JSON.parse((await cli(root, ["--json", "--budget", "1000"])).stdout).budget;
    near(budget.spentUSD, MONTH_TOTAL);

    const forecast = JSON.parse((await cli(root, ["--json", "--forecast"])).stdout).budget;
    near(forecast.spentUSD, MONTH_TOTAL);

    // $32 is over a $30 limit only when Bedrock and Vertex AI are both priced at their own 10% premium.
    // Priced at the Claude API's rate, all three would total $30, which is not over.
    const over = await cli(root, ["--budget", "30", "--strict"]);

    assert.equal(over.code, 1);
    assert.match(over.stderr, /error: .* spend \$32\.00 is \$2\.00 over the \$30\.00 budget\./);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--compare previous adds up all three providers", async () => {
  const root = setupProject("weeks");

  try {
    const { code, stdout, stderr } = await cli(root, ["--json", "--since", "7d", "--compare", "previous"]);
    const { compare, total } = JSON.parse(stdout);

    assert.equal(code, 0, stderr);

    // This week: $10 + $11 + $11. The week before is twice that.
    near(total.costUSD, MONTH_TOTAL);
    near(compare.current.total.costUSD, MONTH_TOTAL);
    near(compare.previous.total.costUSD, 2 * MONTH_TOTAL);
    assert.equal(compare.changePercent, -50);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a text report names the three bills in one note, in a fixed order", async () => {
  const root = setupProject("month");

  try {
    const { code, stdout, stderr } = await cli(root, ["--monthly"]);
    const note =
      "Approximate. Reconcile with your GCP Billing export, your Claude Console usage page and your AWS Cost Explorer.";

    assert.equal(code, 0, stderr);
    assert.equal(stdout.split("Approximate.").length, 2, "one note");
    assert.ok(stdout.trimEnd().endsWith(note), stdout);

    // The order the profiles are listed in does not change the note.
    const file = path.join(root, "profiles.config.json");
    const config = JSON.parse(fs.readFileSync(file, "utf8"));

    config.profiles.reverse();
    fs.writeFileSync(file, JSON.stringify(config));

    assert.ok((await cli(root, ["--monthly"])).stdout.trimEnd().endsWith(note));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a single --provider bedrock run prices at the geography and names AWS", async () => {
  const root = setupProject("month");
  const projects = path.join(root, "config-aws", "projects");
  const base = ["--dir", projects, "--pricing", path.join(root, "pricing.test.json"), "--provider", "bedrock"];

  try {
    for (const [region, expected] of [
      ["global", 10],
      ["us", 11],
      ["in", 11],
    ] as const) {
      const { code, stdout, stderr } = await cli(root, [...base, "--region", region, "--json", "--monthly"]);
      const report = JSON.parse(stdout);

      assert.equal(code, 0, stderr);
      assert.equal(report.provider, "bedrock");
      assert.equal(report.region, region);
      near(report.total.costUSD, expected);
    }

    const table = await cli(root, [...base, "--region", "jp", "--monthly"]);

    assert.match(table.stdout, /^ {2}⎿ {2}Since .* local, region jp \(\+10% over global\)$/m);
    assert.ok(table.stdout.trimEnd().endsWith("Approximate. Reconcile with your AWS Cost Explorer."));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the settings' Vertex region does not reach a Bedrock run, and a Bedrock-only name does not reach Vertex AI", async () => {
  const root = setupProject("month");
  const projects = path.join(root, "config-aws", "projects");
  const base = ["--dir", projects, "--pricing", path.join(root, "pricing.test.json"), "--json", "--monthly"];

  try {
    // The settings are Vertex AI in eu. --provider bedrock starts at global rather than inheriting eu.
    const bedrock = JSON.parse((await cli(root, [...base, "--provider", "bedrock"])).stdout);

    assert.equal(bedrock.region, "global");
    near(bedrock.total.costUSD, 10);

    // With no flag, the settings' own provider and region apply.
    const settings = JSON.parse((await cli(root, base)).stdout);

    assert.deepEqual([settings.provider, settings.region], ["vertex", "eu"]);
    near(settings.total.costUSD, 11);

    // jp is a Bedrock geography. Vertex AI and the Claude API have none.
    for (const provider of ["vertex", "anthropic"]) {
      const result = await cli(root, [...base, "--provider", provider, "--region", "jp"]);

      assert.equal(result.code, 1, provider);
      assert.equal(result.stdout, "", provider);
      assert.match(result.stderr, new RegExp(`region "jp" in --region does not apply to provider "${provider}"`));
    }

    // us-east5 is a Vertex AI endpoint, and the message lists what Bedrock has.
    const wrong = await cli(root, [...base, "--provider", "bedrock", "--region", "us-east5"]);

    assert.equal(wrong.code, 1);
    assert.match(wrong.stderr, /does not apply to provider "bedrock", which has: global, us, eu, jp, au, in\./);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a Bedrock profile region that Vertex AI lacks stops the run until the provider matches", async () => {
  const root = setupProject("month", [{ name: "aws", region: "jp" }]);

  try {
    // No provider on the profile, so it takes the settings' provider, Vertex AI, which has no jp.
    const refused = await cli(root, ["--monthly"]);

    assert.equal(refused.code, 1);
    assert.equal(refused.stdout, "");
    assert.match(refused.stderr, /region "jp" in profile "aws" does not apply to provider "vertex"/);

    // --provider bedrock moves the profile to a provider that has jp.
    const fixed = JSON.parse((await cli(root, ["--provider", "bedrock", "--json", "--monthly"])).stdout);

    assert.deepEqual(
      fixed.profiles.map((p: { provider: string; region: string }) => [p.provider, p.region]),
      [["bedrock", "jp"]],
    );
    near(fixed.total.costUSD, 11);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the dashboard file carries the Bedrock provider and geography", async () => {
  const root = setupProject("month", [{ name: "aws", provider: "bedrock", region: "in" }]);
  const out = path.join(root, "dashboard.html");

  try {
    const { code, stderr } = await cli(root, ["--dashboard", "--out", out]);
    const html = fs.readFileSync(out, "utf8");

    assert.equal(code, 0, stderr);
    assert.match(html, /"provider":"bedrock"/);
    assert.match(html, /"region":"in"/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("only a Vertex AI run warns that a model is not offered at the endpoint", async () => {
  // Opus 4.6 has no Vertex AI listing at the us multi-region endpoint, and Bedrock offers it there.
  // This test needs a real model name and the real pricing table, because the warning comes from Vertex's model lists.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-bedrock-warn-"));

  for (const name of ["bin", "src", "package.json", "pricing.config.json", "tsconfig.json"]) {
    fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
  }

  // Source runs build the dashboard page with Vite, a dev dependency.
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(root, "node_modules"), "junction");

  const dir = path.join(root, "config", "projects", "proj");
  const line = JSON.stringify({
    type: "assistant",
    timestamp: new Date(startOfMonth().getTime() + 1000).toISOString(),
    requestId: "r1",
    message: { id: "m1", model: "claude-opus-4-6", usage: { input_tokens: 1_000_000, output_tokens: 0 } },
  });

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "s.jsonl"), `${line}\n`);
  fs.writeFileSync(path.join(root, "settings.config.json"), JSON.stringify({ storeDir: path.join(root, "data") }));

  const projects = path.join(root, "config", "projects");
  const base = ["--dir", projects, "--region", "us", "--monthly"];

  try {
    const bedrock = await cli(root, [...base, "--provider", "bedrock"]);

    assert.equal(bedrock.code, 0, bedrock.stderr);
    assert.doesNotMatch(bedrock.stdout, /Not offered at the/);
    assert.match(bedrock.stdout, /region us \(\+10% over global\)/);

    const vertex = await cli(root, [...base, "--provider", "vertex"]);

    assert.equal(vertex.code, 0, vertex.stderr);
    assert.match(vertex.stdout, /Not offered at the us endpoint/);

    // The same holds in JSON and in the CSV note on stderr.
    for (const [provider, expected] of [
      ["bedrock", []],
      ["vertex", ["claude-opus-4-6"]],
    ] as const) {
      const report = JSON.parse((await cli(root, [...base, "--provider", provider, "--json"])).stdout);
      assert.deepEqual(report.notInRegion, expected, provider);

      const csv = await cli(root, [...base, "--provider", provider, "--by-day", "--csv"]);
      assert.equal(/not offered at the us endpoint/.test(csv.stderr), expected.length > 0, provider);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
