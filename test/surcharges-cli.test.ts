import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";

import { startOfMonth } from "../src/since.ts";

const ROOT = path.join(import.meta.dirname, "..");
const MILLION = 1_000_000;

// Every message is a few seconds after the month began, so --budget counts all of them at any hour of any day.
const line = (id: string, seconds: number, model: string, usage: Record<string, unknown>) =>
  JSON.stringify({
    type: "assistant",
    timestamp: new Date(startOfMonth().getTime() + seconds * 1000).toISOString(),
    requestId: `r-${id}`,
    message: { id, model, usage },
  });

/**
 * Real models and the real pricing.config.json. Claude Opus 5.5 costs $4 per
 * million input tokens and $20 per million output tokens, so with 1M of each
 * a request is $24:
 *   a: standard                                    $24.00
 *   b: fast mode                                   $48.00
 *   c: US-only inference                           $26.40
 *   d: fast, US-only and three searches            $52.83
 * Claude Sonnet 5.5 is $2 input per million:
 *   e: marked fast but with no fast mode           $2.00
 * On the Claude API the five come to $153.23. Vertex AI and Bedrock ignore
 * the three fields and price them at $24 + $24 + $24 + $24 + $2 = $98.00.
 */
const TRANSCRIPT = [
  line("a", 1, "claude-opus-5-5", {
    input_tokens: MILLION,
    output_tokens: MILLION,
    speed: "standard",
    inference_geo: "",
  }),
  line("b", 2, "claude-opus-5-5", { input_tokens: MILLION, output_tokens: MILLION, speed: "fast" }),
  line("c", 3, "claude-opus-5-5", { input_tokens: MILLION, output_tokens: MILLION, inference_geo: "us" }),
  line("d", 4, "claude-opus-5-5", {
    input_tokens: MILLION,
    output_tokens: MILLION,
    speed: "fast",
    inference_geo: "us",
    server_tool_use: { web_search_requests: 3, web_fetch_requests: 0 },
  }),
  line("e", 5, "claude-sonnet-5-5", { input_tokens: MILLION, output_tokens: 0, speed: "fast" }),
];

function setupProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-surcharges-"));

  for (const name of ["bin", "src", "package.json", "pricing.config.json", "tsconfig.json"]) {
    fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
  }

  // Source runs build the dashboard page with Vite, a dev dependency.
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(root, "node_modules"), "junction");

  const projects = path.join(root, "config", "projects");

  fs.mkdirSync(path.join(projects, "proj"), { recursive: true });
  fs.writeFileSync(path.join(projects, "proj", "s.jsonl"), `${TRANSCRIPT.join("\n")}\n`);
  fs.writeFileSync(path.join(root, "settings.config.json"), JSON.stringify({ storeDir: path.join(root, "data") }));

  return { root, projects };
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

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test("on the Claude API a real transcript is priced with all three charges", async () => {
  const { root, projects } = setupProject();

  try {
    const { code, stdout, stderr } = await cli(root, [
      "--dir",
      projects,
      "--provider",
      "anthropic",
      "--json",
      "--by-model",
    ]);
    const report = JSON.parse(stdout);

    assert.equal(code, 0, stderr);
    near(report.total.costUSD, 153.23);
    near(report.byModel["claude-opus-5-5"].costUSD, 151.23);
    near(report.byModel["claude-sonnet-5-5"].costUSD, 2);

    assert.deepEqual(report.surcharges, {
      fast: { messages: 2, usd: 48 },
      usGeo: { messages: 2, usd: 7.2 },
      webSearch: { searches: 3, usd: 0.03 },
      fastWithoutMode: ["claude-sonnet-5-5"],
    });

    // The standard cost of the five messages is 4 x $24 + $2, and the three charges add the rest.
    const { fast, usGeo, webSearch } = report.surcharges;

    near(4 * 24 + 2 + fast.usd + usGeo.usd + webSearch.usd, report.total.costUSD);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("on Vertex AI and Bedrock the same transcript prices at the standard rate, with no extra lines", async () => {
  const { root, projects } = setupProject();

  try {
    for (const provider of ["vertex", "bedrock"]) {
      const json = await cli(root, ["--dir", projects, "--provider", provider, "--json"]);
      const report = JSON.parse(json.stdout);

      assert.equal(json.code, 0, json.stderr);
      near(report.total.costUSD, 98);
      assert.equal("surcharges" in report, false, provider);

      const table = await cli(root, ["--dir", projects, "--provider", provider]);

      assert.doesNotMatch(table.stdout, /added|Marked fast/, provider);
      assert.equal(table.stderr, "", provider);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the table, monthly table and CSV all say what the charges added", async () => {
  const { root, projects } = setupProject();
  const base = ["--dir", projects, "--provider", "anthropic"];

  try {
    const table = await cli(root, base);

    assert.match(table.stdout, /^ {5}Fast mode added \$48\.00 over 2 messages\.$/m);
    assert.match(table.stdout, /^ {5}US-only inference added \$7\.20 over 2 messages\.$/m);
    assert.match(table.stdout, /^ {5}Web search added \$0\.03 for 3 searches\.$/m);
    assert.match(
      table.stdout,
      /^ {5}⚠ Marked fast, but the model has no fast mode\. Priced at the standard rate\n {7}claude-sonnet-5-5$/m,
    );
    assert.match(table.stdout, /Reconcile with your Claude Console usage page\.$/m);

    const monthly = await cli(root, [...base, "--by-month"]);

    assert.match(monthly.stdout, /Fast mode added \$48\.00 over 2 messages\./);

    // A CSV has no place for the lines, so it says so on stderr and leaves stdout as a table of rows.
    const csv = await cli(root, [...base, "--csv", "--by-model"]);

    assert.ok(csv.stdout.startsWith("model,"), csv.stdout);
    assert.doesNotMatch(csv.stdout, /added/);
    assert.match(
      csv.stderr,
      /^claude-cost: note: the CSV costs include charges beyond the token rates: fast mode added \$48\.00, US-only inference added \$7\.20, web search added \$0\.03\.$/m,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--strict does not fail on a charge, and --budget counts it", async () => {
  const { root, projects } = setupProject();
  const base = ["--dir", projects, "--provider", "anthropic"];

  try {
    // A model marked fast without fast mode is priced at the standard rate. It is not an unpriced model.
    const strict = await cli(root, [...base, "--strict"]);

    assert.equal(strict.code, 0, strict.stderr);
    assert.equal(strict.stderr, "");

    // All five messages are in the current month, so --budget counts every charge.
    const budget = JSON.parse((await cli(root, [...base, "--json", "--budget", "1000"])).stdout).budget;

    near(budget.spentUSD, 153.23);

    // The same transcript on Vertex AI is $98.00, so a budget that ignored the provider would show it.
    const vertex = JSON.parse(
      (await cli(root, ["--dir", projects, "--provider", "vertex", "--json", "--budget", "1000"])).stdout,
    );

    near(vertex.budget.spentUSD, 98);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the dashboard file carries the charges in its data", async () => {
  const { root, projects } = setupProject();
  const out = path.join(root, "dashboard.html");

  try {
    const { code, stderr } = await cli(root, [
      "--dir",
      projects,
      "--provider",
      "anthropic",
      "--dashboard",
      "--out",
      out,
    ]);

    assert.equal(code, 0, stderr);

    const html = fs.readFileSync(out, "utf8");
    const data = JSON.parse(
      /<script type="application\/json" id="claude-cost-data">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "null",
    );

    near(data.warnings.surcharges.fast.usd, 48);
    assert.equal(data.warnings.surcharges.webSearch.searches, 3);
    near(
      data.facts.cost.reduce((sum: number, cost: number) => sum + cost, 0),
      153.23,
    );

    // Vertex AI has the same transcript at the standard rate and no surcharges key.
    await cli(root, ["--dir", projects, "--provider", "vertex", "--dashboard", "--out", out]);

    const vertex = JSON.parse(
      /<script type="application\/json" id="claude-cost-data">([\s\S]*?)<\/script>/.exec(
        fs.readFileSync(out, "utf8"),
      )?.[1] ?? "null",
    );

    assert.equal("surcharges" in vertex.warnings, false);
    near(
      vertex.facts.cost.reduce((sum: number, cost: number) => sum + cost, 0),
      98,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
