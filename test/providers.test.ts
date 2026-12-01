import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import { resolveSource } from "../src/cli.ts";
import { loadProfiles } from "../src/profiles.ts";
import {
  DEFAULT_PROVIDER,
  PROVIDERS,
  billingSources,
  checkProviderRegion,
  joinNames,
  reconcileNote,
  validateProvider,
} from "../src/providers.ts";
import { loadPricing, priceForModel } from "../src/pricing.ts";
import { validateRegion } from "../src/regions.ts";
import { loadSettings } from "../src/settings.ts";
import { readApp } from "../src/dashboard/render.ts";
import type { SourceFlags } from "../src/cli.ts";
import type { Profile } from "../src/types.ts";

const fixture = path.join(import.meta.dirname, "fixtures", "profile-sample");

function writeJson(name: string, body: unknown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-providers-"));
  const file = path.join(dir, name);

  fs.writeFileSync(file, JSON.stringify(body));
  return file;
}

test("vertex is the default provider", () => {
  assert.equal(DEFAULT_PROVIDER, "vertex");
  assert.deepEqual([...PROVIDERS], ["vertex", "anthropic", "bedrock"]);
});

test("validateProvider accepts known providers and names the source of an unknown one", () => {
  assert.equal(validateProvider("anthropic", "--provider"), "anthropic");
  assert.equal(validateProvider("vertex", "--provider"), "vertex");
  assert.equal(validateProvider("bedrock", "--provider"), "bedrock");
  assert.throws(
    () => validateProvider("azure", "--provider"),
    /unknown provider "azure" in --provider\. Use one of: vertex, anthropic, bedrock\./,
  );
});

test("the anthropic provider has only the global endpoint, and vertex has every region", () => {
  checkProviderRegion("anthropic", "global", "--region");
  checkProviderRegion("vertex", "us-east5", "--region");

  assert.throws(
    () => checkProviderRegion("anthropic", "us", "--region"),
    /region "us" in --region does not apply to provider "anthropic", which has one global endpoint\./,
  );
});

test("the claude api charges the global list prices", () => {
  // A provider changes no rate on its own. The region does, and anthropic always has the global one.
  const global = loadPricing(undefined, "global");

  assert.equal(priceForModel(global, "claude-opus-5-5").input, 4);
  assert.equal(priceForModel(global, "claude-fable-5-2").output, 40);
});

test("the note under a report names the bill of each provider, in a fixed order", () => {
  assert.equal(reconcileNote(["vertex"]), "Approximate. Reconcile with your GCP Billing export.");
  assert.equal(reconcileNote(["anthropic"]), "Approximate. Reconcile with your Claude Console usage page.");
  assert.equal(reconcileNote([]), reconcileNote(["vertex"]));

  const both = "Approximate. Reconcile with your GCP Billing export and your Claude Console usage page.";

  assert.equal(reconcileNote(["vertex", "anthropic"]), both);
  assert.equal(reconcileNote(["anthropic", "vertex", "anthropic"]), both);
});

test("the dashboard footer names the same bills as the report note, for every provider", () => {
  const app = readApp(path.join(import.meta.dirname, "../src/dashboard"));

  for (const provider of PROVIDERS) {
    const [source] = billingSources([provider]);

    assert.ok(app.includes(`${provider}: "${source}"`), `app.ts names ${source} for ${provider}`);
  }

  // The page joins names with its own copy of joinNames. Run it and compare, so formatting does not matter.
  const at = app.indexOf("function joinNames");
  assert.notEqual(at, -1, "app.ts has a joinNames function");

  const context = vm.createContext({});
  vm.runInContext(app.slice(at, app.indexOf("\n}\n", at) + 3), context);

  const pageJoin = (names: string[]): string => vm.runInContext(`joinNames(${JSON.stringify(names)})`, context);

  for (const names of [[], ["a"], ["a", "b"], ["a", "b", "c"]]) {
    assert.equal(pageJoin(names), joinNames(names), JSON.stringify(names));
  }
});

test("loadSettings reads a provider and keeps global as the region of the claude api", () => {
  const settings = loadSettings(writeJson("settings.config.json", { _comment: "direct", provider: "anthropic" }));

  assert.equal(settings.provider, "anthropic");
  assert.equal(settings.region, "global");
});

test("loadSettings rejects an unknown provider and a region the provider does not have", () => {
  const settings = (body: unknown) => writeJson("settings.config.json", body);

  assert.throws(() => loadSettings(settings({ provider: "azure" })), /unknown provider "azure"/);
  assert.throws(() => loadSettings(settings({ provider: 1 })), /invalid provider .*expected a string/);
  assert.throws(
    () => loadSettings(settings({ provider: "anthropic", region: "eu" })),
    /region "eu" in .* does not apply to provider "anthropic"/,
  );

  // The order of the keys in the file does not matter.
  assert.throws(
    () => loadSettings(settings({ region: "eu", provider: "anthropic" })),
    /region "eu" in .* does not apply to provider "anthropic"/,
  );

  assert.equal(loadSettings(settings({ provider: "vertex", region: "eu" })).region, "eu");
  assert.equal(loadSettings(settings({ provider: "anthropic", region: "global" })).region, "global");
});

test("loadProfiles reads an optional provider and rejects a region the provider does not have", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-profiles-"));
  const workDir = path.join(root, "work");

  fs.mkdirSync(path.join(workDir, "projects"), { recursive: true });

  const file = writeJson("profiles.config.json", {
    profiles: [
      { name: "vertex", dir: fixture },
      { name: "direct", dir: workDir, provider: "anthropic" },
    ],
  });

  const profiles = loadProfiles(file);

  assert.ok(profiles);
  assert.equal(profiles[0].provider, null);
  assert.equal(profiles[1].provider, "anthropic");

  const bad = (entry: Record<string, unknown>) =>
    writeJson("profiles.config.json", { profiles: [{ name: "direct", dir: fixture, ...entry }] });

  assert.throws(() => loadProfiles(bad({ provider: "azure" })), /unknown provider "azure" in profile "direct"/);
  assert.throws(() => loadProfiles(bad({ provider: 3 })), /invalid profile "direct": provider must be a string/);
  assert.throws(
    () => loadProfiles(bad({ provider: "anthropic", region: "us" })),
    /region "us" in profile "direct" does not apply to provider "anthropic"/,
  );

  // Without a provider the profile may name any region. The CLI checks it against the provider that applies.
  assert.equal(loadProfiles(bad({ region: "us" }))?.[0].region, "us");
});

// The pairing rules of resolveSource, without a settings file or a profile file on disk.
const PRICING_FILE = path.join(import.meta.dirname, "..", "pricing.config.json");

const profile = (extra: Partial<Profile> = {}): Profile => ({
  name: "work",
  dir: "/home/work",
  configuredDir: "~/.work",
  projectsDir: "/home/work/projects",
  pricing: null,
  provider: null,
  region: null,
  ...extra,
});

const flags = (extra: Partial<SourceFlags> = {}): SourceFlags => ({
  pricingFlag: PRICING_FILE,
  providerFlag: null,
  regionFlag: null,
  settings: { provider: "vertex", region: "global" },
  ...extra,
});

test("a flag beats the profile and the profile beats the settings, for the provider", () => {
  const settings = { provider: "vertex" as const, region: "global" };

  assert.equal(resolveSource({ profile: null, ...flags({ settings }) }).provider, "vertex");
  assert.equal(
    resolveSource({ profile: null, ...flags({ settings: { ...settings, provider: "anthropic" } }) }).provider,
    "anthropic",
  );
  assert.equal(
    resolveSource({ profile: profile({ provider: "anthropic" }), ...flags({ settings }) }).provider,
    "anthropic",
  );
  assert.equal(
    resolveSource({ profile: profile({ provider: "anthropic" }), ...flags({ settings, providerFlag: "vertex" }) })
      .provider,
    "vertex",
  );
});

test("the settings' region applies to the settings' provider and to no other", () => {
  const settings = { provider: "vertex" as const, region: "eu" };

  assert.equal(resolveSource({ profile: null, ...flags({ settings }) }).region, "eu");

  // A profile on the claude api does not inherit a Vertex endpoint from the settings.
  const direct = resolveSource({ profile: profile({ provider: "anthropic" }), ...flags({ settings }) });

  assert.equal(direct.provider, "anthropic");
  assert.equal(direct.region, "global");
  assert.equal(priceForModel(direct.pricing, "claude-opus-5-5").input, 4);

  // The same goes for --provider anthropic with a Vertex region in the settings.
  assert.equal(resolveSource({ profile: null, ...flags({ settings, providerFlag: "anthropic" }) }).region, "global");
});

test("a flag or profile region the provider does not have is an error that names its source", () => {
  assert.throws(
    () => resolveSource({ profile: null, ...flags({ providerFlag: "anthropic", regionFlag: "us" }) }),
    /region "us" in --region does not apply to provider "anthropic"/,
  );

  assert.throws(
    () => resolveSource({ profile: profile({ region: "eu" }), ...flags({ providerFlag: "anthropic" }) }),
    /region "eu" in profile "work" does not apply to provider "anthropic"/,
  );

  // A profile region is checked against the provider that applies, even one set in the settings.
  assert.throws(
    () =>
      resolveSource({
        profile: profile({ region: "eu" }),
        ...flags({ settings: { provider: "anthropic", region: "global" } }),
      }),
    /region "eu" in profile "work" does not apply to provider "anthropic"/,
  );
});

test("a vertex source keeps its regional price, and an anthropic one prices at the global rates", () => {
  const vertexUs = resolveSource({ profile: null, ...flags({ regionFlag: "us" }) });
  const direct = resolveSource({ profile: null, ...flags({ providerFlag: "anthropic" }) });

  assert.ok(Math.abs(priceForModel(vertexUs.pricing, "claude-opus-5-5").input - 4.4) < 1e-9);
  assert.equal(priceForModel(direct.pricing, "claude-opus-5-5").input, 4);
  assert.equal(priceForModel(direct.pricing, "claude-opus-5-5")._notInRegion, undefined);
});

// What each provider accepts as a region.
const REGIONS_OF = {
  vertex: ["global", "us", "eu", "us-east5", "europe-west1", "asia-southeast1", "asia-east1"],
  anthropic: ["global"],
  bedrock: ["global", "us", "eu", "jp", "au", "in"],
} as const;

test("each provider accepts exactly its own regions", () => {
  const every = [...new Set(Object.values(REGIONS_OF).flat())];

  for (const provider of PROVIDERS) {
    for (const region of every) {
      const allowed = (REGIONS_OF[provider] as readonly string[]).includes(region);

      if (allowed) {
        checkProviderRegion(provider, region, "--region");
      } else {
        assert.throws(
          () => checkProviderRegion(provider, region, "--region"),
          new RegExp(`region "${region}" in --region does not apply to provider "${provider}"`),
          `${provider} ${region}`,
        );
      }
    }
  }

  // "us" and "eu" are names of both Vertex AI and Bedrock.
  for (const provider of ["vertex", "bedrock"] as const) {
    checkProviderRegion(provider, "us", "--region");
    checkProviderRegion(provider, "eu", "--region");
  }
});

test("a rejected region lists what the provider has", () => {
  assert.throws(
    () => checkProviderRegion("bedrock", "us-east5", "--region"),
    /which has: global, us, eu, jp, au, in\./,
  );

  assert.throws(
    () => checkProviderRegion("vertex", "jp", 'profile "work"'),
    /region "jp" in profile "work" does not apply to provider "vertex", which has: global, us, eu, us-east5, /,
  );

  // The single-region message keeps the hint it had before Bedrock.
  assert.throws(
    () => checkProviderRegion("anthropic", "in", "--region"),
    /which has one global endpoint\. Use region "global" or provider "vertex"\.$/,
  );

  // A provider with several regions lists them and adds no hint.
  assert.throws(() => checkProviderRegion("bedrock", "apac", "--region"), /which has: global, us, eu, jp, au, in\.$/);
});

test("validateRegion accepts every region of every provider, and the Vertex names still come first", () => {
  for (const region of Object.values(REGIONS_OF).flat()) assert.equal(validateRegion(region, "--region"), region);

  assert.throws(
    () => validateRegion("mars", "--region"),
    /unknown region "mars" in --region\. Use one of: global, us, eu, us-east5, europe-west1, asia-southeast1, asia-east1, jp, au, in\./,
  );
});

test("the note under a report joins three bills with commas and one and", () => {
  assert.equal(joinNames([]), "");
  assert.equal(joinNames(["a"]), "a");
  assert.equal(joinNames(["a", "b"]), "a and b");
  assert.equal(joinNames(["a", "b", "c"]), "a, b and c");

  assert.equal(reconcileNote(["bedrock"]), "Approximate. Reconcile with your AWS Cost Explorer.");
  assert.equal(
    reconcileNote(["bedrock", "anthropic", "vertex"]),
    "Approximate. Reconcile with your GCP Billing export, your Claude Console usage page and your AWS Cost Explorer.",
  );
  assert.equal(
    reconcileNote(["bedrock", "vertex"]),
    "Approximate. Reconcile with your GCP Billing export and your AWS Cost Explorer.",
  );
});

test("loadSettings reads the bedrock provider with its own regions", () => {
  const settings = (body: unknown) => writeJson("settings.config.json", body);

  assert.deepEqual(
    (({ provider, region }) => ({ provider, region }))(loadSettings(settings({ provider: "bedrock", region: "jp" }))),
    { provider: "bedrock", region: "jp" },
  );

  // The order of the keys does not matter, and a Vertex-only name fails with the provider's list.
  assert.throws(
    () => loadSettings(settings({ region: "us-east5", provider: "bedrock" })),
    /region "us-east5" in .* does not apply to provider "bedrock", which has: global, us, eu, jp, au, in\./,
  );

  assert.throws(
    () => loadSettings(settings({ provider: "vertex", region: "jp" })),
    /region "jp" in .* does not apply to provider "vertex"/,
  );
});

test("loadProfiles reads a bedrock profile and checks its region against the provider", () => {
  const bad = (entry: Record<string, unknown>) =>
    writeJson("profiles.config.json", { profiles: [{ name: "aws", dir: fixture, ...entry }] });

  const profile = loadProfiles(bad({ provider: "bedrock", region: "au" }))?.[0];

  assert.equal(profile?.provider, "bedrock");
  assert.equal(profile?.region, "au");

  assert.throws(
    () => loadProfiles(bad({ provider: "bedrock", region: "asia-east1" })),
    /region "asia-east1" in profile "aws" does not apply to provider "bedrock"/,
  );

  // Without a provider, a Bedrock-only name passes here and the CLI checks it against the provider that applies.
  assert.equal(loadProfiles(bad({ region: "jp" }))?.[0].region, "jp");
});
