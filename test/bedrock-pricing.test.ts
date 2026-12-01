import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { BEDROCK_REGIONS } from "../src/regions.ts";
import { loadPricing, priceForModel } from "../src/pricing.ts";
import type { Rates } from "../src/types.ts";

const FIELDS: (keyof Rates)[] = ["input", "output", "cacheWrite", "cacheWrite1h", "cacheRead"];

interface AwsModel {
  global: { rates: Rates; longContext?: Rates };
  regional: { rates: Rates; longContext?: Rates };
}

// AWS's on-demand prices for the models in pricing.config.json, see the comment in the file.
const aws: { publicationDate: string; models: Record<string, AwsModel> } = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "fixtures", "bedrock-prices.json"), "utf8"),
);

const close = (actual: number, expected: number, label: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} != ${expected}`);

function sameRates(actual: Rates, expected: Rates, label: string) {
  for (const field of FIELDS) close(actual[field], expected[field], `${label} ${field}`);
}

test("the bedrock fixture lists every model in pricing.config.json, and nothing else", () => {
  const keys = Object.keys(loadPricing()).sort();

  assert.deepEqual(Object.keys(aws.models).sort(), keys);
  assert.match(aws.publicationDate, /^\d{4}-\d\d-\d\dT/);
});

test("pricing.config.json is Bedrock's global price for every model", () => {
  const table = loadPricing();

  for (const [key, model] of Object.entries(aws.models)) {
    sameRates(priceForModel(table, key), model.global.rates, key);
  }
});

test("a bedrock region costs what AWS charges for it, for every model and geography", () => {
  for (const region of BEDROCK_REGIONS.filter((r) => r !== "global")) {
    const table = loadPricing(undefined, region, "bedrock");

    for (const [key, model] of Object.entries(aws.models)) {
      sameRates(priceForModel(table, key), model.regional.rates, `${region} ${key}`);
    }
  }
});

test("a long-context tier that both sides list costs the same, and the regional tier is 1.1x", () => {
  const global = loadPricing(undefined, "global", "bedrock");
  const regional = loadPricing(undefined, "jp", "bedrock");
  let compared = 0;

  for (const [key, model] of Object.entries(aws.models)) {
    const tier = priceForModel(global, key).longContext;

    if (!model.global.longContext || !tier) continue;

    sameRates(tier, model.global.longContext, `${key} long context`);
    sameRates(
      priceForModel(regional, key).longContext as Rates,
      model.regional.longContext as Rates,
      `jp ${key} long context`,
    );

    compared += 1;
  }

  assert.equal(compared, 1, "Haiku 5.5 is the one model with a tier on both sides");
});

test("Sonnet 4.5 has a long-context tier that Bedrock does not list, so no one can pass its threshold", () => {
  const sonnet = priceForModel(loadPricing(), "claude-sonnet-4-5");

  // Bedrock gives Sonnet 4.5 a 200,000-token window, which is the tier's threshold. A prompt cannot go over it.
  assert.equal(sonnet.longContext?.threshold, 200_000);
  assert.equal(aws.models["claude-sonnet-4-5"].global.longContext, undefined);
});

test("bedrock does not warn that a model is missing from a region", () => {
  // Vertex AI lists no Claude 5 model at us-east5, and warns. Bedrock has no such list.
  const vertex = loadPricing(undefined, "us-east5", "vertex");
  const bedrock = loadPricing(undefined, "us", "bedrock");

  assert.equal(priceForModel(vertex, "claude-opus-5-5")._notInRegion, true);

  for (const key of Object.keys(aws.models)) {
    assert.equal(priceForModel(bedrock, key)._notInRegion, undefined, key);
  }

  // Opus 4.6 is not listed at Vertex's us multi-region endpoint, and Bedrock offers it there.
  assert.equal(priceForModel(loadPricing(undefined, "us", "vertex"), "claude-opus-4-6")._notInRegion, true);
  assert.equal(priceForModel(bedrock, "claude-opus-4-6")._notInRegion, undefined);
});

test("a bedrock geography that Vertex AI lacks prices without throwing", () => {
  // regionOffers once indexed Vertex's model lists by region name, which threw for jp, au and in.
  for (const region of ["jp", "au", "in"]) {
    assert.doesNotThrow(() => loadPricing(undefined, region, "bedrock"), region);
    assert.doesNotThrow(() => loadPricing(undefined, region), region);
  }
});

test("Bedrock model IDs with every geography prefix price like the base model", () => {
  const table = loadPricing();
  const ids: [string, string][] = [
    ["anthropic.claude-opus-5-5", "claude-opus-5-5"],
    ["global.anthropic.claude-opus-4-6-v1", "claude-opus-4-6"],
    ["us.anthropic.claude-sonnet-4-6", "claude-sonnet-4-6"],
    ["eu.anthropic.claude-haiku-4-5-20251001-v1:0", "claude-haiku-4-5"],
    ["jp.anthropic.claude-sonnet-4-6", "claude-sonnet-4-6"],
    ["au.anthropic.claude-opus-4-6-v1", "claude-opus-4-6"],
    ["in.anthropic.claude-haiku-4-5-20251001-v1:0", "claude-haiku-4-5"],
    ["anthropic.claude-fable-5-2", "claude-fable-5-2"],
    ["us.anthropic.claude-opus-4-5-20251101-v1:0", "claude-opus-4-5"],
  ];

  for (const [id, key] of ids) assert.equal(priceForModel(table, id), table[key], id);

  // Retired models stay unknown, and an application inference profile ARN has no model name in it.
  for (const id of [
    "anthropic.claude-opus-4-1-20250805-v1:0",
    "anthropic.claude-sonnet-4-20250514-v1:0",
    "arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abc123xyz",
  ]) {
    assert.equal(priceForModel(table, id)._unknown, true, id);
  }
});
