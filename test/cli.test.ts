import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify, stripVTControlCharacters } from "node:util";

import { run } from "../src/cli.ts";

const BIN = path.join(import.meta.dirname, "..", "bin", "claude-cost.ts");

test("rejects --by-model together with --by-month", async () => {
  await assert.rejects(run(["--by-model", "--by-month"]), /use either --by-model or --by-month, not both/);
});

test("rejects --no-cache together with --rebuild-cache", async () => {
  await assert.rejects(run(["--no-cache", "--rebuild-cache"]), /use either --no-cache or --rebuild-cache, not both/);
});

test("rejects an empty --out with --dashboard", async () => {
  await assert.rejects(run(["--dashboard", "--out", ""]), /--out needs a file path/);
});

test("rejects an invalid --since before scanning anything", async () => {
  await assert.rejects(run(["--since", "1"]), /invalid --since value: "1"/);
});

/**
 * A transcript directory and a pricing file with round prices, so the
 * expected costs are easy to check by hand:
 *   m1 (claude-test-a): two snapshots, the larger one is kept. $1 + $2 = $3.
 *   m2 (claude-test-b): 1M cache writes with an empty breakdown. $4.
 *   m3 (claude-mystery): not in the pricing file. $0.
 * With `priceMystery` the pricing file lists claude-mystery at $0, so no model is unpriced.
 */
function setupProject({ priceMystery = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-cli-"));
  const projects = path.join(root, "projects");
  const session = path.join(projects, "my-project");
  fs.mkdirSync(session, { recursive: true });

  const lines = [
    {
      timestamp: "2026-09-15T12:00:00.000Z",
      requestId: "r1",
      message: {
        id: "m1",
        model: "claude-test-a",
        usage: { input_tokens: 1_000_000, output_tokens: 1 },
      },
    },
    {
      timestamp: "2026-09-15T12:00:01.000Z",
      requestId: "r1",
      message: {
        id: "m1",
        model: "claude-test-a",
        usage: { input_tokens: 1_000_000, output_tokens: 1_000_000 },
      },
    },
    {
      timestamp: "2026-10-15T12:00:00.000Z",
      requestId: "r2",
      message: {
        id: "m2",
        model: "claude-test-b@20260101",
        usage: {
          input_tokens: 0,
          output_tokens: 0,
          cache_creation_input_tokens: 1_000_000,
          cache_creation: {},
        },
      },
    },
    {
      timestamp: "2026-10-20T12:00:00.000Z",
      requestId: "r3",
      message: {
        id: "m3",
        model: "claude-mystery",
        usage: { input_tokens: 500, output_tokens: 0 },
      },
    },
  ];

  fs.writeFileSync(path.join(session, "session.jsonl"), lines.map((line) => JSON.stringify(line)).join("\n"));

  const pricing = path.join(root, "pricing.json");
  const zero = { cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0 };

  fs.writeFileSync(
    pricing,
    JSON.stringify({
      "claude-test-a": { ...zero, input: 1, output: 2 },
      "claude-test-b": { ...zero, input: 0, output: 0, cacheWrite: 4 },
      ...(priceMystery && { "claude-mystery": { ...zero, input: 0, output: 0 } }),
    }),
  );

  return { projects, pricing };
}

// Run the CLI on the test project. Unlike `cli`, a non-zero exit does not throw.
async function cliResult(args: string[], options?: { priceMystery?: boolean }) {
  const { projects, pricing } = setupProject(options);

  try {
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

    return { code: 0, stdout, stderr, pricing };
  } catch (error) {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };
    return { code, stdout, stderr, pricing };
  }
}

async function cli(args: string[]) {
  const result = await cliResult(args);

  assert.equal(result.code, 0, result.stderr);
  return result;
}

test("prints a per-model table with the total and unknown models", async () => {
  const { stdout, pricing } = await cli(["--by-model"]);
  const text = stripVTControlCharacters(stdout);

  assert.match(text, /^ {5}claude-test-a +1M +1M +0 +0 +1 +\$3\.00  █+/m);
  assert.match(text, /^ {5}claude-test-b@20260101 +0 +0 +0 +1M +1 +\$4\.00  █+/m);
  assert.match(text, /^ {5}total .* 3 +\$7\.00$/m);
  assert.ok(text.includes(`Add them to ${pricing}`));
  assert.match(text, /^ {5}claude-mystery .* \$0\.00$/m);
  assert.match(text, /^ {7}claude-mystery$/m);
  assert.match(stdout, /Reconcile with your GCP Billing export/);
});

test("prints a JSON report that dedupes snapshots and keeps cache writes", async () => {
  const report = JSON.parse((await cli(["--json", "--by-model"])).stdout);

  assert.equal(report.region, "global");
  assert.equal(report.groupedBy, "model");
  assert.equal(report.total.costUSD, 7);
  assert.equal(report.total.messages, 3);
  assert.equal(report.total.outputTokens, 1_000_000);
  assert.equal(report.total.cacheWriteTokens, 1_000_000);
  assert.equal(report.byModel["claude-test-a"].costUSD, 3);
  assert.equal(report.byModel["claude-test-b@20260101"].costUSD, 4);
  assert.deepEqual(report.unknownModels, ["claude-mystery"]);
});

test("splits the JSON report by month and applies --since", async () => {
  const all = JSON.parse((await cli(["--json", "--by-month"])).stdout);

  assert.deepEqual(Object.keys(all.byMonth), ["2026-09", "2026-10"]);
  assert.equal(all.byMonth["2026-09"].total.costUSD, 3);
  assert.equal(all.byMonth["2026-10"].total.costUSD, 4);
  assert.equal(all.total.costUSD, 7);

  const recent = JSON.parse((await cli(["--json", "--by-month", "--since", "2026-10-01"])).stdout);

  assert.deepEqual(Object.keys(recent.byMonth), ["2026-10"]);
  assert.equal(recent.total.costUSD, 4);
  assert.equal(recent.total.messages, 2);
});

test("warns on stderr about unpriced models and still exits 0", async () => {
  const { code, stdout, stderr, pricing } = await cliResult(["--by-model"]);

  assert.equal(code, 0);
  assert.equal(stderr, `claude-cost: warning: models missing from ${pricing} are priced at $0: claude-mystery\n`);
  assert.match(stripVTControlCharacters(stdout), /^ {5}total .* 3 +\$7\.00$/m);
});

test("keeps stdout valid JSON when it warns about unpriced models", async () => {
  const { stdout, stderr } = await cli(["--json"]);

  assert.deepEqual(JSON.parse(stdout).unknownModels, ["claude-mystery"]);
  assert.match(stderr, /^claude-cost: warning: /);
});

test("--strict prints the report, names the unpriced models and exits 1", async () => {
  for (const mode of [["--by-model"], ["--by-month"], ["--json"]]) {
    const { code, stdout, stderr, pricing } = await cliResult([...mode, "--strict"]);

    assert.equal(code, 1, mode.join(" "));
    assert.equal(stderr, `claude-cost: error: models missing from ${pricing} are priced at $0: claude-mystery\n`);
    assert.match(stdout, /\$7\.00|"costUSD": 7/);
  }
});

test("--strict exits 0 and stays silent when every model is priced", async () => {
  const { code, stderr } = await cliResult(["--by-model", "--strict"], { priceMystery: true });

  assert.equal(code, 0);
  assert.equal(stderr, "");
});

test("--strict ignores unpriced usage before --since", async () => {
  // claude-mystery was used on 2026-10-20.
  const { code, stderr } = await cliResult(["--since", "2026-10-21", "--strict"]);

  assert.equal(code, 0);
  assert.equal(stderr, "");
});

test("rejects --dashboard together with the other report modes", async () => {
  for (const flag of ["--json", "--by-model", "--by-month", "--monthly"] as const) {
    await assert.rejects(run(["--dashboard", flag]), new RegExp(`use either --dashboard or ${flag}, not both`));
  }
});

test("rejects --out without --dashboard", async () => {
  await assert.rejects(run(["--out", "d.html"]), /--out needs --dashboard/);
});

test("has no option to open a browser", async () => {
  await assert.rejects(run(["--dashboard", "--open"]), /Unknown option '--open'/);
});

test("writes the dashboard to --out and prints the totals", async () => {
  const { projects, pricing } = setupProject();
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-out-")), "nested", "d.html");

  const { stdout } = await promisify(execFile)(process.execPath, [
    BIN,
    "--dashboard",
    "--out",
    out,
    "--dir",
    projects,
    "--pricing",
    pricing,
    "--provider",
    "vertex",
    "--region",
    "global",
    "--no-cache",
  ]);
  const text = stripVTControlCharacters(stdout);

  assert.ok(text.includes(`Dashboard written to ${out}`));
  assert.ok(text.includes(`Open in your browser: ${pathToFileURL(out).href}\n`));
  assert.match(text, /\$7\.00 across 1 session, /);
  assert.match(text, /^1M input, 1M output, 0 cache read, 1M cache write, 3 messages$/m);

  const html = fs.readFileSync(out, "utf8");

  assert.ok(html.includes('"version":1'));
  assert.ok(html.includes('"unknownModels":["claude-mystery"]'));
});

test("--strict writes the dashboard, then exits 1 for unpriced models", async () => {
  const { projects, pricing } = setupProject();
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-out-")), "d.html");
  const args = [
    BIN,
    "--dashboard",
    "--out",
    out,
    "--dir",
    projects,
    "--pricing",
    pricing,
    "--provider",
    "vertex",
    "--region",
    "global",
  ];

  const lenient = await promisify(execFile)(process.execPath, [...args, "--no-cache"]);

  assert.match(lenient.stderr, /^claude-cost: warning: models missing from .* are priced at \$0: claude-mystery\n$/);

  await assert.rejects(promisify(execFile)(process.execPath, [...args, "--no-cache", "--strict"]), (error) => {
    const { code, stdout, stderr } = error as { code: number; stdout: string; stderr: string };

    assert.equal(code, 1);
    assert.ok(stdout.includes(`Dashboard written to ${out}`));
    assert.match(stderr, /^claude-cost: error: models missing from .* are priced at \$0: claude-mystery\n$/);
    return true;
  });

  assert.ok(fs.existsSync(out));
});

test("names --out when the dashboard cannot be written", async () => {
  const { projects, pricing } = setupProject();
  // A file where a folder is needed, so the write cannot succeed.
  const blocker = path.join(path.dirname(projects), "blocker");
  fs.writeFileSync(blocker, "");

  await assert.rejects(
    run([
      "--dashboard",
      "--out",
      path.join(blocker, "d.html"),
      "--dir",
      projects,
      "--pricing",
      pricing,
      "--provider",
      "vertex",
      "--region",
      "global",
      "--no-cache",
    ]),
    /cannot write the dashboard to .*d\.html: .*Pass --out <path>/,
  );
});

test("rejects --backup together with any other option", async () => {
  for (const flags of [
    ["--json"],
    ["--by-month"],
    ["--dashboard"],
    ["--budget", "5"],
    ["--forecast"],
    ["--since", "7d"],
    ["--no-cache"],
    ["--dir", "x"],
  ]) {
    await assert.rejects(
      run(["--backup", "b", ...flags]),
      new RegExp(`use either --backup or ${flags[0]}, not both`),
      flags.join(" "),
    );
  }
});

test("rejects an empty --backup", async () => {
  await assert.rejects(run(["--backup", ""]), /--backup needs a folder path/);
  await assert.rejects(run(["--backup", "  "]), /--backup needs a folder path/);
});

test("--provider anthropic prices at the global rates and names the Claude Console in the note", async () => {
  const vertex = await cli(["--by-model"]);
  const direct = await cli(["--provider", "anthropic", "--by-model"]);
  const text = stripVTControlCharacters(direct.stdout);

  // The same rates, so the same totals.
  assert.match(text, /^ {5}total .* 3 +\$7\.00$/m);
  assert.match(text, /Approximate\. Reconcile with your Claude Console usage page\./);
  assert.doesNotMatch(text, /GCP Billing/);
  assert.match(vertex.stdout, /Reconcile with your GCP Billing export/);

  // Each run has its own temporary pricing file, so that path is the only other difference.
  const normalize = (output: string) =>
    stripVTControlCharacters(output)
      .replace(/\S+pricing\.json/, "<pricing>")
      .replace(/GCP Billing export/, "Claude Console usage page");

  assert.equal(normalize(vertex.stdout), normalize(direct.stdout));
});

test("--json reports the provider next to the region", async () => {
  const direct = JSON.parse((await cli(["--provider", "anthropic", "--json", "--by-model"])).stdout);
  const vertex = JSON.parse((await cli(["--json", "--by-model"])).stdout);

  assert.equal(direct.provider, "anthropic");
  assert.equal(direct.region, "global");
  assert.equal(direct.total.costUSD, 7);
  assert.equal(vertex.provider, "vertex");
  assert.equal(vertex.total.costUSD, 7);

  const monthly = JSON.parse((await cli(["--provider", "anthropic", "--json", "--by-month"])).stdout);
  assert.equal(monthly.provider, "anthropic");
});

test("--provider anthropic does not take a regional endpoint, and the message names the flag", async () => {
  const result = await cliResult(["--provider", "anthropic", "--region", "us"]);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /region "us" in --region does not apply to provider "anthropic"/);
  assert.equal(result.stdout, "");
});

test("--provider rejects an unknown backend before scanning", async () => {
  const result = await cliResult(["--provider", "azure"]);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /unknown provider "azure" in --provider\. Use one of: vertex, anthropic, bedrock\./);
});

test("--provider anthropic adds nothing to the header of a table", async () => {
  // Global is the default region, so the scope line stays quiet for the Claude API.
  const text = stripVTControlCharacters((await cli(["--provider", "anthropic"])).stdout);
  assert.match(text, /^ {2}⎿ {2}All history$/m);
});

// The page bundles every bill name, so the provider in the data is what picks the Claude Console.
// test/page/interactions.test.ts checks the footer the page renders from it.
test("--provider anthropic writes a dashboard priced for the Claude API", async () => {
  const { projects, pricing } = setupProject();
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-out-")), "d.html");

  await promisify(execFile)(process.execPath, [
    BIN,
    "--dashboard",
    "--out",
    out,
    "--dir",
    projects,
    "--pricing",
    pricing,
    "--provider",
    "anthropic",
    "--region",
    "global",
    "--no-cache",
  ]);

  const html = fs.readFileSync(out, "utf8");

  assert.match(html, /"provider":"anthropic"/);
  assert.doesNotMatch(html, /"provider":"(vertex|bedrock)"/);
});
