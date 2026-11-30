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

/**
 * The CLI reads profiles.config.json and settings.config.json from its own
 * project root, and a test cannot hand it other ones. So this copies the
 * program into a temporary project root, writes both files there, and runs the
 * real binary from the copy. The sources use only Node built-ins.
 *
 * The settings choose the claude api with a Vertex region left over from an
 * earlier setup. Two profiles share one transcript layout:
 *   direct: no provider, so it takes the settings' provider, anthropic, at global.
 *   vertex: provider vertex in region us, which costs 10% more per token.
 * Both are priced from a file that charges $10 per million input tokens, so
 * every figure below is easy to check by hand.
 *
 * `fixture` picks what each profile's transcript holds. The two never mix,
 * because a message from a few days ago is in this month on some days and not
 * on others:
 *   month: $10 at the base rate from the first second of this month, and
 *     $50 from 2020 that no month check may count.
 *   weeks: $10 this week, $20 the week before, and $1,000 from 30 days ago
 *     that is in neither period.
 */
function setupProject(fixture: "month" | "weeks") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-sources-"));

  for (const name of ["bin", "src", "package.json"]) {
    fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
  }

  const zero = { output: 0, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0 };
  const pricing = path.join(root, "pricing.test.json");

  fs.writeFileSync(pricing, JSON.stringify({ "claude-test-a": { ...zero, input: 10 } }));

  const transcript = (name: string) =>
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

  const profiles = ["direct", "vertex"].map((name) => {
    const dir = path.join(root, `config-${name}`);
    const session = path.join(dir, "projects", "proj");

    fs.mkdirSync(session, { recursive: true });

    fs.writeFileSync(path.join(session, "s.jsonl"), `${transcript(name).join("\n")}\n`);
    return { name, dir };
  });

  fs.writeFileSync(
    path.join(root, "profiles.config.json"),
    JSON.stringify({
      profiles: [
        { name: "direct", dir: profiles[0].dir, pricing },
        { name: "vertex", dir: profiles[1].dir, pricing, provider: "vertex", region: "us" },
      ],
    }),
  );

  fs.writeFileSync(
    path.join(root, "settings.config.json"),
    JSON.stringify({ provider: "anthropic", region: "global", storeDir: path.join(root, "data") }),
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

/**
 * The month fixture costs $10 for `direct` at the Claude API's rate and $11
 * for `vertex` at the `us` rate, which adds 10%. A run that priced both
 * profiles with one provider's region would give $20 or $22.
 */
const MONTH_TOTAL = 21;

test("each profile is priced with its own provider and region", async () => {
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
      ],
    );

    assert.equal(report.profiles[0].total.costUSD, 10);
    assert.ok(Math.abs(report.profiles[1].total.costUSD - 11) < 1e-9, String(report.profiles[1].total.costUSD));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--budget adds up each profile at its own provider's price", async () => {
  const root = setupProject("month");

  try {
    const { code, stdout, stderr } = await cli(root, ["--json", "--budget", "1000"]);
    const { budget } = JSON.parse(stdout);

    assert.equal(code, 0, stderr);

    // $10 at global plus $11 at the us endpoint.
    assert.ok(Math.abs(budget.spentUSD - MONTH_TOTAL) < 1e-9, String(budget.spentUSD));
    assert.equal(budget.budgetUSD, 1000);
    assert.equal(budget.overBudget, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--budget warns, and --strict fails, when the mixed spend passes the limit", async () => {
  const root = setupProject("month");

  try {
    // $21 is over a $20 budget only when the vertex profile is priced at its own rate.
    // Both profiles at the Claude API's rate would total $20, which is not over.
    const lenient = await cli(root, ["--budget", "20"]);

    assert.equal(lenient.code, 0);
    assert.match(lenient.stderr, /warning: .* spend \$21\.00 is \$1\.00 over the \$20\.00 budget\./);

    const strict = await cli(root, ["--budget", "20", "--strict"]);

    assert.equal(strict.code, 1);
    assert.match(strict.stderr, /error: .* spend \$21\.00 is \$1\.00 over the \$20\.00 budget\./);

    // A limit above the mixed spend leaves the run silent.
    const under = await cli(root, ["--budget", "25", "--strict"]);

    assert.equal(under.code, 0, under.stderr);
    assert.equal(under.stderr, "");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--forecast reads the same mixed month as --budget", async () => {
  const root = setupProject("month");

  try {
    const { stdout, stderr } = await cli(root, ["--json", "--forecast"]);
    const { budget } = JSON.parse(stdout);

    assert.equal(stderr, "");
    assert.ok(Math.abs(budget.spentUSD - MONTH_TOTAL) < 1e-9, String(budget.spentUSD));
    assert.ok(budget.forecast, "a forecast key");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--compare previous adds up each profile at its own provider's price", async () => {
  const root = setupProject("weeks");

  try {
    const { code, stdout, stderr } = await cli(root, ["--json", "--since", "7d", "--compare", "previous"]);
    const { compare, total } = JSON.parse(stdout);

    assert.equal(code, 0, stderr);

    // This week: $10 for direct and $11 for vertex. The week before: $20 and $22.
    assert.ok(Math.abs(total.costUSD - 21) < 1e-9, String(total.costUSD));
    assert.ok(Math.abs(compare.current.total.costUSD - 21) < 1e-9, String(compare.current.total.costUSD));
    assert.ok(Math.abs(compare.previous.total.costUSD - 42) < 1e-9, String(compare.previous.total.costUSD));
    assert.ok(Math.abs(compare.changeUSD - -21) < 1e-9, String(compare.changeUSD));
    assert.equal(compare.changePercent, -50);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a text report names each provider's bill once, and the compare block follows it", async () => {
  const root = setupProject("weeks");

  try {
    const { code, stdout, stderr } = await cli(root, ["--since", "7d", "--compare", "previous", "--budget", "1000"]);

    assert.equal(code, 0, stderr);

    const note = "Approximate. Reconcile with your GCP Billing export and your Claude Console usage page.";

    assert.equal(stdout.split("Approximate.").length, 2, "one note");
    assert.ok(stdout.includes(note), stdout);
    assert.ok(stdout.indexOf(note) < stdout.indexOf("Compared with the previous period"));
    assert.match(stdout, /^ {5}all models +\$21\.00 +\$42\.00 +-\$21\.00 \(-50%\)$/m);
    // These messages are in this month on some days only, so the figure is not checked here.
    assert.match(stdout, /Spent +\$[\d.]+ of \$1000\.00 budget/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a profile region the provider does not have stops --budget and --compare, naming the profile", async () => {
  const root = setupProject("month");

  try {
    // The vertex profile now asks for a region the settings' provider cannot serve.
    const file = path.join(root, "profiles.config.json");
    const config = JSON.parse(fs.readFileSync(file, "utf8"));

    delete config.profiles[1].provider;
    fs.writeFileSync(file, JSON.stringify(config));

    for (const args of [["--budget", "5"], ["--since", "7d", "--compare", "previous"], ["--monthly"]]) {
      const { code, stdout, stderr } = await cli(root, args);

      assert.equal(code, 1, args.join(" "));
      assert.equal(stdout, "", args.join(" "));
      assert.match(stderr, /region "us" in profile "vertex" does not apply to provider "anthropic"/, args.join(" "));
    }

    // A flag that moves every profile to Vertex makes the same profile valid again.
    const fixed = await cli(root, ["--provider", "vertex", "--json", "--budget", "1000"]);

    assert.equal(fixed.code, 0, fixed.stderr);

    // Both profiles are Vertex now. The settings' region belongs to the settings' provider, anthropic,
    // so `direct` is at global ($10) and `vertex` keeps its own us region ($11).
    const { budget } = JSON.parse(fixed.stdout);

    assert.ok(Math.abs(budget.spentUSD - MONTH_TOTAL) < 1e-9, String(budget.spentUSD));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a profile on the claude api does not inherit the settings' Vertex region, in every mode", async () => {
  const root = setupProject("month");

  try {
    // Vertex settings with the eu endpoint. `direct` now has no provider, so it would take both.
    fs.writeFileSync(
      path.join(root, "settings.config.json"),
      JSON.stringify({ provider: "vertex", region: "eu", storeDir: path.join(root, "data") }),
    );

    const file = path.join(root, "profiles.config.json");
    const config = JSON.parse(fs.readFileSync(file, "utf8"));

    config.profiles[0].provider = "anthropic";
    fs.writeFileSync(file, JSON.stringify(config));

    // `direct` is on the Claude API at global ($10). `vertex` asks for us ($11), whatever the settings say.
    const report = JSON.parse((await cli(root, ["--json", "--monthly"])).stdout);

    assert.deepEqual(
      report.profiles.map((p: { name: string; provider: string; region: string }) => [p.name, p.provider, p.region]),
      [
        ["direct", "anthropic", "global"],
        ["vertex", "vertex", "us"],
      ],
    );

    const { budget } = JSON.parse((await cli(root, ["--json", "--budget", "1000"])).stdout);

    assert.ok(Math.abs(budget.spentUSD - MONTH_TOTAL) < 1e-9, String(budget.spentUSD));

    // With no profile file, the settings' own region applies: eu costs 10% more.
    fs.rmSync(file);

    const single = await cli(root, [
      "--dir",
      path.join(root, "config-direct", "projects"),
      "--pricing",
      path.join(root, "pricing.test.json"),
      "--json",
      "--monthly",
    ]);
    const { provider, region, total } = JSON.parse(single.stdout);

    assert.deepEqual([provider, region], ["vertex", "eu"]);
    assert.ok(Math.abs(total.costUSD - 11) < 1e-9, String(total.costUSD));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
