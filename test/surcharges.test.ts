import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { aggregate, aggregateByMonth } from "../src/aggregate.ts";
import { normalizeUsage } from "../src/parse.ts";
import { computeCost, costBreakdown, loadPricing, priceForModel, surchargeBreakdown } from "../src/pricing.ts";
import { renderJson } from "../src/report/json.ts";
import { renderMonthlyJson } from "../src/report/monthlyJson.ts";
import { renderMonthlyTable } from "../src/report/monthlyTable.ts";
import { renderProfileReports } from "../src/report/profiles.ts";
import { csvNotes } from "../src/report/csv.ts";
import { surchargeLines, surchargesJson } from "../src/report/surcharges.ts";
import { renderTable } from "../src/report/table.ts";
import { FAST_MODELS, FAST_MULTIPLIER, US_GEO_MULTIPLIER, WEB_SEARCH_USD } from "../src/surcharges.ts";
import { sumSurcharges } from "../src/totals.ts";
import type { Provider } from "../src/providers.ts";
import type { Profile, RawUsage, Surcharges, UsageEvent } from "../src/types.ts";

const plain = (text: string) => stripVTControlCharacters(text);

const close = (actual: number, expected: number, label = "") =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label} ${actual} != ${expected}`);

/**
 * 1M of every token kind, so a cost is easy to work out by hand. Claude Opus
 * 5.5 is $4 input, $20 output, $5 cache write and $0.20 cache read per million,
 * which makes a standard request $29.20.
 */
const MILLION: RawUsage = {
  input_tokens: 1_000_000,
  output_tokens: 1_000_000,
  cache_creation_input_tokens: 1_000_000,
  cache_read_input_tokens: 1_000_000,
};

const STANDARD = 4 + 20 + 5 + 0.2;

const tableFor = (provider: Provider, region = "global") => loadPricing(undefined, region, provider);

const opus = (provider: Provider, extra: RawUsage = {}) => {
  const usage = normalizeUsage({ ...MILLION, ...extra });
  return { usage, price: priceForModel(tableFor(provider), "claude-opus-5-5") };
};

test("normalizeUsage reads only the exact values that mark a charge", () => {
  const read = (raw: RawUsage) => {
    const { fast, usGeo, webSearches } = normalizeUsage(raw);
    return { fast, usGeo, webSearches };
  };

  assert.deepEqual(read({ speed: "fast", inference_geo: "us", server_tool_use: { web_search_requests: 2 } }), {
    fast: true,
    usGeo: true,
    webSearches: 2,
  });

  // What Claude Code writes for an ordinary request, as in the transcripts on disk.
  assert.deepEqual(
    read({ speed: "standard", inference_geo: "", server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 } }),
    { fast: undefined, usGeo: undefined, webSearches: undefined },
  );

  // Anything else is the usual rate, whatever its type.
  for (const raw of [
    {},
    { speed: "FAST", inference_geo: "US" },
    { speed: "turbo", inference_geo: "global" },
    { speed: true, inference_geo: 1 },
    { speed: null, inference_geo: null },
  ] as RawUsage[]) {
    assert.deepEqual(read(raw), { fast: undefined, usGeo: undefined, webSearches: undefined }, JSON.stringify(raw));
  }
});

test("normalizeUsage counts searches only when they are a positive number", () => {
  const searches = (value: unknown) =>
    normalizeUsage({ server_tool_use: { web_search_requests: value as number } }).webSearches;

  assert.equal(searches(1), 1);
  assert.equal(searches(7), 7);

  for (const value of [0, -3, "4", null, undefined, Number.NaN, Number.POSITIVE_INFINITY, [2], {}]) {
    assert.equal(searches(value), undefined, `${typeof value}: ${JSON.stringify(value) ?? "undefined"}`);
  }

  // server_tool_use itself may be missing or the wrong type.
  for (const tools of [undefined, null, 5, "x", [], [{ web_search_requests: 3 }]]) {
    assert.equal(normalizeUsage({ server_tool_use: tools } as unknown as RawUsage).webSearches, undefined);
  }

  // Other keys in it, such as web_fetch_requests, are ignored.
  assert.equal(normalizeUsage({ server_tool_use: { web_fetch_requests: 9 } }).webSearches, undefined);
});

test("a message with none of these fields normalizes exactly as before", () => {
  const usage = normalizeUsage(MILLION);

  assert.deepEqual(Object.keys(usage).sort(), [
    "cacheRead",
    "cacheWrite",
    "cacheWrite1h",
    "cacheWrite5m",
    "hasCacheBreakdown",
    "input",
    "output",
  ]);
});

test("on the claude api, fast mode doubles every rate and US-only inference adds 10%", () => {
  const cost = (extra: RawUsage) => {
    const { price, usage } = opus("anthropic", extra);
    return computeCost(price, usage);
  };

  close(cost({}), STANDARD, "standard");
  close(cost({ speed: "fast" }), STANDARD * 2, "fast");
  close(cost({ inference_geo: "us" }), STANDARD * 1.1, "us");
  close(cost({ speed: "fast", inference_geo: "us" }), STANDARD * 2.2, "fast and us");

  // These are the published multipliers. The test fails on any change to them, so a change needs a new source.
  assert.equal(FAST_MULTIPLIER, 2);
  assert.equal(US_GEO_MULTIPLIER, 1.1);
});

test("each kind of token is scaled, caches included", () => {
  const { price, usage } = opus("anthropic", { speed: "fast", inference_geo: "us" });
  const parts = costBreakdown(price, usage);

  close(parts.input, 4 * 2.2, "input");
  close(parts.output, 20 * 2.2, "output");
  close(parts.cacheWrite, 5 * 2.2, "cache write");
  close(parts.cacheRead, 0.2 * 2.2, "cache read");
});

test("both cache write lifetimes scale", () => {
  const usage = normalizeUsage({
    cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 },
    speed: "fast",
  });

  // 5-minute write $5 and 1-hour write $8, both doubled.
  close(computeCost(priceForModel(tableFor("anthropic"), "claude-opus-5-5"), usage), (5 + 8) * 2);
});

test("a web search costs one cent, whatever else the request is", () => {
  const cost = (extra: RawUsage) => {
    const { price, usage } = opus("anthropic", extra);
    return computeCost(price, usage);
  };

  assert.equal(WEB_SEARCH_USD, 0.01);
  close(cost({ server_tool_use: { web_search_requests: 3 } }), STANDARD + 0.03, "three searches");

  // Searches are not scaled by fast mode or the US multiplier.
  close(
    cost({ speed: "fast", inference_geo: "us", server_tool_use: { web_search_requests: 3 } }),
    STANDARD * 2.2 + 0.03,
    "scaled tokens, flat searches",
  );

  // computeCost alone charges searches with no tokens. A real scan drops a record with no tokens, see eventsFromRecord.
  const only = normalizeUsage({ server_tool_use: { web_search_requests: 100 } });
  close(computeCost(priceForModel(tableFor("anthropic"), "claude-opus-5-5"), only), 1, "one hundred searches");
});

test("the four kinds of cost always add up to the whole, searches included", () => {
  for (const extra of [
    {},
    { speed: "fast" },
    { inference_geo: "us" },
    { speed: "fast", inference_geo: "us", server_tool_use: { web_search_requests: 5 } },
    { server_tool_use: { web_search_requests: 1 } },
  ] as RawUsage[]) {
    const { price, usage } = opus("anthropic", extra);
    const parts = costBreakdown(price, usage);

    close(
      parts.input + parts.output + parts.cacheWrite + parts.cacheRead,
      computeCost(price, usage),
      JSON.stringify(extra),
    );
  }
});

test("vertex and bedrock ignore all three, so their totals do not move", () => {
  const extra: RawUsage = { speed: "fast", inference_geo: "us", server_tool_use: { web_search_requests: 9 } };

  for (const provider of ["vertex", "bedrock"] as const) {
    const { price, usage } = opus(provider, extra);

    assert.equal(price._surcharges, undefined, provider);
    close(computeCost(price, usage), STANDARD, provider);
    assert.deepEqual(surchargeBreakdown(price, usage), { fast: 0, usGeo: 0, webSearch: 0, fastWithoutMode: false });
  }

  // A regional endpoint keeps its own 10% and nothing is added on top.
  const us = priceForModel(tableFor("bedrock", "us"), "claude-opus-5-5");

  close(computeCost(us, normalizeUsage({ ...MILLION, ...extra })), STANDARD * 1.1, "bedrock us");
});

test("a fast request to a model without fast mode keeps the standard rate and is reported", () => {
  const sonnet = priceForModel(tableFor("anthropic"), "claude-sonnet-5-5");
  const usage = normalizeUsage({ input_tokens: 1_000_000, speed: "fast" });

  // Sonnet 5.5 is $2 input per million.
  close(computeCost(sonnet, usage), 2, "standard rate");
  assert.equal(surchargeBreakdown(sonnet, usage).fastWithoutMode, true);
  assert.equal(surchargeBreakdown(sonnet, usage).fast, 0);

  // US-only inference does not depend on the model.
  close(computeCost(sonnet, normalizeUsage({ input_tokens: 1_000_000, speed: "fast", inference_geo: "us" })), 2.2);
});

test("only the models with fast mode on the claude api are marked", () => {
  const table = tableFor("anthropic");

  for (const key of Object.keys(table)) {
    assert.equal(table[key]._fast === true, FAST_MODELS.includes(key), key);
    assert.equal(table[key]._surcharges, true, key);
  }

  assert.deepEqual([...FAST_MODELS].sort(), ["claude-fable-5-2", "claude-opus-5", "claude-opus-5-5"]);

  for (const key of FAST_MODELS) assert.ok(key in table, `${key} is priced in pricing.config.json`);
});

test("a fast message to a model with fast mode is priced from the fable and opus rates", () => {
  const table = tableFor("anthropic");

  // Fable 5.2 is $8 input and $40 output, so fast is $16 and $80 as on Anthropic's pricing page.
  const fable = priceForModel(table, "claude-fable-5-2");
  const usage = normalizeUsage({ input_tokens: 1_000_000, output_tokens: 1_000_000, speed: "fast" });

  close(computeCost(fable, usage), 16 + 80, "fable 5.2");

  // Opus 5.5 is $8 and $40, and Opus 5 is $10 and $50.
  close(computeCost(priceForModel(table, "claude-opus-5-5"), usage), 8 + 40, "opus 5.5");
  close(computeCost(priceForModel(table, "claude-opus-5"), usage), 10 + 50, "opus 5");
});

test("the US multiplier applies to the long-context tier too", () => {
  const haiku = priceForModel(tableFor("anthropic"), "claude-haiku-5-5");

  // Over 100,000 prompt tokens Haiku 5.5 is $0.50 input and $2.50 output.
  const usage = normalizeUsage({ input_tokens: 200_000, output_tokens: 1_000_000, inference_geo: "us" });

  close(computeCost(haiku, usage), ((200_000 * 0.5 + 1_000_000 * 2.5) / 1_000_000) * 1.1, "long context at us");
});

test("an unknown model costs nothing, searches included", () => {
  const unknown = priceForModel(tableFor("anthropic"), "claude-mystery");
  const usage = normalizeUsage({ input_tokens: 1_000_000, speed: "fast", server_tool_use: { web_search_requests: 5 } });

  assert.equal(computeCost(unknown, usage), 0);
  assert.equal(surchargeBreakdown(unknown, usage).fastWithoutMode, false);
});

test("surchargeBreakdown gives what each charge added, and they add to the whole", () => {
  const { price, usage } = opus("anthropic", {
    speed: "fast",
    inference_geo: "us",
    server_tool_use: { web_search_requests: 4 },
  });

  const extra = surchargeBreakdown(price, usage);

  close(extra.fast, STANDARD, "fast added the standard cost again");
  close(extra.usGeo, STANDARD * 2 * 0.1, "US added 10% of the fast cost");
  close(extra.webSearch, 0.04, "four searches");
  close(STANDARD + extra.fast + extra.usGeo + extra.webSearch, computeCost(price, usage), "the parts make the whole");
});

// ---------------------------------------------------------------------------
// Aggregation and reports

let nextId = 0;

function event(extra: RawUsage = {}, model = "claude-opus-5-5", ts = "2026-12-01T10:00:00Z"): UsageEvent {
  nextId += 1;

  return {
    ts: new Date(ts),
    model,
    usage: normalizeUsage({ ...MILLION, ...extra }),
    messageId: `m${nextId}`,
    requestId: `r${nextId}`,
    file: "/p/s.jsonl",
  };
}

const events = () => [
  event(),
  event({ speed: "fast" }),
  event({ inference_geo: "us" }),
  event({ speed: "fast", inference_geo: "us", server_tool_use: { web_search_requests: 3 } }),
  event({ speed: "fast" }, "claude-sonnet-5-5"),
];

test("aggregate adds up what each charge added, and the total includes it", async () => {
  const result = await aggregate(events(), { pricing: tableFor("anthropic") });
  const { surcharges } = result;

  assert.ok(surcharges);

  // Two opus messages were fast and each added $29.20. The sonnet one was marked fast and added nothing.
  assert.equal(surcharges.fast.messages, 2);
  close(surcharges.fast.usd, 2 * STANDARD, "fast");

  // The US charge is 10% of the standard cost for one message, and of the doubled cost for the other.
  assert.equal(surcharges.usGeo.messages, 2);
  close(surcharges.usGeo.usd, STANDARD * 0.1 + STANDARD * 2 * 0.1, "us");

  assert.equal(surcharges.webSearch.searches, 3);
  close(surcharges.webSearch.usd, 0.03, "search");
  assert.deepEqual(surcharges.fastWithoutMode, ["claude-sonnet-5-5"]);

  // Four opus messages and one sonnet one. The standard sonnet cost is 1M input and 1M output, cache included.
  const sonnet = computeCost(
    priceForModel(tableFor("anthropic"), "claude-sonnet-5-5"),
    normalizeUsage({ ...MILLION, speed: "fast" }),
  );

  close(result.total.costUSD, STANDARD * (1 + 2 + 1.1 + 2.2) + 0.03 + sonnet, "total");
});

test("a scan with none of these charges has no surcharges key at all", async () => {
  const plainEvents = [event(), event()];

  for (const provider of ["anthropic", "vertex", "bedrock"] as const) {
    const result = await aggregate(plainEvents, { pricing: tableFor(provider) });

    assert.equal("surcharges" in result, false, provider);
  }

  // The same events with the charges, priced for Vertex AI, also have none.
  const result = await aggregate(events(), { pricing: tableFor("vertex") });

  assert.equal("surcharges" in result, false);
  // Four opus messages at $29.20 and one sonnet message at half of that, since Sonnet 5.5 costs half as much.
  close(result.total.costUSD, 4 * STANDARD + STANDARD / 2, "vertex prices all five at the standard rate");
});

test("a grouped scan and a monthly scan carry the same totals", async () => {
  const byModel = await aggregate(events(), { pricing: tableFor("anthropic"), groupBy: "model" });
  const monthly = await aggregateByMonth(events(), { pricing: tableFor("anthropic") });

  assert.deepEqual(monthly.surcharges, byModel.surcharges);
  close(monthly.total.costUSD, byModel.total.costUSD);

  // The groups add up to the total, so no charge was left out of a group.
  close(
    [...byModel.groups.values()].reduce((sum, totals) => sum + totals.costUSD, 0),
    byModel.total.costUSD,
  );
});

test("the table prints one line for each charge, and a warning for a model without fast mode", async () => {
  const result = await aggregate(events(), { pricing: tableFor("anthropic"), groupBy: "model" });
  const text = plain(renderTable(result, { groupBy: "model", since: null, provider: "anthropic" }));

  assert.match(text, /^ {5}Fast mode added \$58\.40 over 2 messages\.$/m);
  assert.match(text, /^ {5}US-only inference added \$8\.76 over 2 messages\.$/m);
  assert.match(text, /^ {5}Web search added \$0\.03 for 3 searches\.$/m);
  assert.match(
    text,
    /^ {5}⚠ Marked fast, but the model has no fast mode\. Priced at the standard rate\n {7}claude-sonnet-5-5$/m,
  );

  // The lines come before the note and after the table.
  assert.ok(text.indexOf("total") < text.indexOf("Fast mode added"));
  assert.ok(text.indexOf("Web search added") < text.indexOf("Approximate."));
});

test("a table for a scan without these charges has no extra line", async () => {
  const result = await aggregate([event(), event()], { pricing: tableFor("anthropic") });
  const text = plain(renderTable(result, { groupBy: null, since: null, provider: "anthropic" }));

  assert.doesNotMatch(text, /added|Marked fast/);
  assert.deepEqual(surchargeLines(undefined), []);
});

test("one search, one message and one model read in the singular", () => {
  const surcharges: Surcharges = {
    fast: { messages: 1, usd: 1 },
    usGeo: { messages: 1, usd: 1 },
    webSearch: { searches: 1, usd: 0.01 },
    fastWithoutMode: [],
  };

  const text = plain(surchargeLines(surcharges).join("\n"));

  assert.match(text, /Fast mode added \$1\.00 over 1 message\./);
  assert.match(text, /US-only inference added \$1\.00 over 1 message\./);
  assert.match(text, /Web search added \$0\.01 for 1 search\./);
});

test("JSON has a surcharges key only when the scan had a charge, and rounds the dollars", async () => {
  const withCharges = await aggregate(events(), { pricing: tableFor("anthropic") });
  const json = JSON.parse(
    renderJson(withCharges, { groupBy: null, since: null, provider: "anthropic", region: "global" }),
  );

  assert.deepEqual(json.surcharges, {
    fast: { messages: 2, usd: 58.4 },
    usGeo: { messages: 2, usd: 8.76 },
    webSearch: { searches: 3, usd: 0.03 },
    fastWithoutMode: ["claude-sonnet-5-5"],
  });

  const without = await aggregate([event()], { pricing: tableFor("anthropic") });
  const plainJson = JSON.parse(renderJson(without, { groupBy: null, since: null, provider: "anthropic" }));

  assert.equal("surcharges" in plainJson, false);
  assert.deepEqual(surchargesJson(undefined), {});

  // The default provider's JSON has the same keys it had before this change.
  const vertex = await aggregate(events(), { pricing: tableFor("vertex") });

  assert.deepEqual(Object.keys(JSON.parse(renderJson(vertex, { groupBy: null, since: null }))).sort(), [
    "archivedTranscripts",
    "generatedAt",
    "groupedBy",
    "notInRegion",
    "since",
    "skippedLines",
    "total",
    "unknownModels",
  ]);
});

test("monthly output carries the charges once, as a table and as JSON", async () => {
  const monthly = await aggregateByMonth(events(), { pricing: tableFor("anthropic") });
  const raw = renderMonthlyJson(monthly, { since: null, provider: "anthropic", region: "global" });

  assert.equal(raw.split('"surcharges"').length, 2, "one key");
  assert.equal(JSON.parse(raw).surcharges.fast.messages, 2);
  assert.match(
    plain(renderMonthlyTable(monthly, { since: null, provider: "anthropic" })),
    /Fast mode added \$58\.40 over 2 messages\./,
  );
});

test("sumSurcharges adds scans, merges the model lists and returns nothing when there is nothing", async () => {
  const one = (await aggregate(events(), { pricing: tableFor("anthropic") })).surcharges;
  const sum = sumSurcharges([one, one, undefined]);

  assert.ok(sum);
  assert.equal(sum.fast.messages, 4);
  close(sum.fast.usd, 4 * STANDARD);
  assert.equal(sum.webSearch.searches, 6);
  assert.deepEqual(sum.fastWithoutMode, ["claude-sonnet-5-5"], "a model listed in both scans appears once");

  assert.equal(sumSurcharges([]), undefined);
  assert.equal(sumSurcharges([undefined, undefined]), undefined);
});

// ---------------------------------------------------------------------------
// Profiles and CSV

const profile = (name: string): Profile => ({
  name,
  dir: `/home/${name}`,
  configuredDir: `~/.${name}`,
  projectsDir: `/home/${name}/projects`,
  pricing: null,
  provider: null,
  region: null,
});

async function profileReport(name: string, provider: Provider, list: UsageEvent[]) {
  return {
    profile: profile(name),
    provider,
    region: "global",
    pricingFile: "pricing.config.json",
    result: await aggregate(list, { pricing: tableFor(provider), groupBy: null }),
  };
}

test("profile reports show each profile's charges, and the sum only when two profiles have them", async () => {
  const direct = await profileReport("direct", "anthropic", events());
  const other = await profileReport("other", "anthropic", events());
  const vertex = await profileReport("vertex", "vertex", events());

  const allProfiles = (text: string) => text.slice(text.indexOf("All profiles"));
  const count = (text: string) => text.split("Fast mode added").length - 1;

  // One profile with charges: its own section has the lines, and the total block does not repeat them.
  const one = plain(
    renderProfileReports({ byMonth: false, groupBy: null, reports: [direct, vertex] }, { since: null, json: false }),
  );

  assert.equal(count(one), 1);
  assert.equal(count(allProfiles(one)), 0);

  // Two: each section has them, and the total block adds them up.
  const two = plain(
    renderProfileReports({ byMonth: false, groupBy: null, reports: [direct, other] }, { since: null, json: false }),
  );

  assert.equal(count(two), 3);
  assert.match(allProfiles(two), /Fast mode added \$116\.80 over 4 messages\./);
  assert.match(allProfiles(two), /Web search added \$0\.06 for 6 searches\./);

  // None: nothing is printed anywhere.
  const none = plain(
    renderProfileReports({ byMonth: false, groupBy: null, reports: [vertex] }, { since: null, json: false }),
  );

  assert.doesNotMatch(none, /added/);
});

test("profile JSON puts each profile's charges on the profile and the sum at the top", async () => {
  const reports = [
    await profileReport("direct", "anthropic", events()),
    await profileReport("vertex", "vertex", events()),
  ];

  const json = JSON.parse(
    renderProfileReports({ byMonth: false, groupBy: null, reports }, { since: null, json: true }),
  );

  assert.equal(json.profiles[0].surcharges.fast.messages, 2);
  assert.equal("surcharges" in json.profiles[1], false);
  assert.equal(json.surcharges.fast.messages, 2);
  close(json.surcharges.fast.usd, 2 * STANDARD);

  // With no charges at all the top level has no key.
  const quiet = JSON.parse(
    renderProfileReports(
      { byMonth: false, groupBy: null, reports: [await profileReport("vertex", "vertex", events())] },
      { since: null, json: true },
    ),
  );

  assert.equal("surcharges" in quiet, false);
});

test("the CSV note names each charge once, summed over every scan", async () => {
  const scan = async (provider: Provider) => ({
    region: "global",
    result: { ...(await aggregate(events(), { pricing: tableFor(provider) })), skippedUndated: 0 },
  });

  const notes = csvNotes([await scan("anthropic"), await scan("anthropic")]);

  assert.deepEqual(notes, [
    "claude-cost: note: the CSV costs include charges beyond the token rates: " +
      "fast mode added $116.80, US-only inference added $17.52, web search added $0.06.",
    "claude-cost: warning: marked fast, but the model has no fast mode, so it is priced at the standard rate: claude-sonnet-5-5",
  ]);

  // A Vertex AI scan, or one with no charges, adds no note.
  assert.deepEqual(csvNotes([await scan("vertex")]), []);
});

test("a custom pricing file keeps fast mode for any spelling of a fast model's key", () => {
  const rates = { input: 4, output: 20, cacheWrite: 5, cacheWrite1h: 8, cacheRead: 0.2 };

  // Keys that name a model with fast mode, spelled as priceForModel accepts a model ID, and keys that do not.
  const withFast = [
    "claude-opus-5-5",
    "claude-opus-5.5",
    "claude-opus-5-5-20260101",
    "claude-opus-5-5@20260101",
    "CLAUDE-OPUS-5-5",
  ];
  const without = [
    "claude-opus-5-6",
    "claude-opus-5-55",
    "claude-opus-4-8",
    "claude-sonnet-5-5",
    "claude-fable-5-1",
    "my-claude-opus-5-5",
  ];

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-fast-keys-"));
  const file = path.join(dir, "pricing.json");

  try {
    fs.writeFileSync(file, JSON.stringify(Object.fromEntries([...withFast, ...without].map((key) => [key, rates]))));

    const table = loadPricing(file, "global", "anthropic");
    const usage = normalizeUsage({ input_tokens: 1_000_000, speed: "fast" });

    for (const key of withFast) {
      assert.equal(table[key]._fast, true, key);
      close(computeCost(table[key], usage), 8, key);
      assert.equal(surchargeBreakdown(table[key], usage).fastWithoutMode, false, key);
    }

    for (const key of without) {
      assert.equal(table[key]._fast, undefined, key);
      close(computeCost(table[key], usage), 4, key);
      assert.equal(surchargeBreakdown(table[key], usage).fastWithoutMode, true, key);
    }

    // A model ID that resolves to a dotted key gets the same price as the default table's key.
    close(computeCost(priceForModel(table, "claude-opus-5.5"), usage), 8);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the CSV note also names a model marked fast that has no fast mode", async () => {
  const sonnet = await aggregate([event({ speed: "fast" }, "claude-sonnet-5-5")], { pricing: tableFor("anthropic") });
  const notes = csvNotes([{ region: "global", result: { ...sonnet, skippedUndated: 0 } }]);

  assert.deepEqual(notes, [
    "claude-cost: warning: marked fast, but the model has no fast mode, so it is priced at the standard rate: claude-sonnet-5-5",
  ]);

  // With a charge as well, the warning is a second line.
  const both = await aggregate([event({ speed: "fast" }), event({ speed: "fast" }, "claude-sonnet-5-5")], {
    pricing: tableFor("anthropic"),
  });

  assert.equal(csvNotes([{ region: "global", result: { ...both, skippedUndated: 0 } }]).length, 2);
});
