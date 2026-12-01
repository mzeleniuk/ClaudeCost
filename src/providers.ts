import { BEDROCK_REGIONS, DEFAULT_REGION, VERTEX_REGIONS } from "./regions.ts";

/**
 * Billing backends claude-cost can price usage for. All use the rates in
 * pricing.config.json: the global endpoints of Vertex AI and Amazon Bedrock
 * and the Claude API charge the same list prices. Vertex AI and Bedrock add
 * 10% for a regional endpoint.
 */
export const PROVIDERS = ["vertex", "anthropic", "bedrock"] as const;

export type Provider = (typeof PROVIDERS)[number];

export const DEFAULT_PROVIDER: Provider = "vertex";

function isProvider(value: string): value is Provider {
  return PROVIDERS.some((provider) => provider === value);
}

// Throw unless `provider` is a known backend. `source` names where it came from.
export function validateProvider(provider: string, source: string): Provider {
  if (!isProvider(provider)) {
    throw new Error(`unknown provider "${provider}" in ${source}. Use one of: ${PROVIDERS.join(", ")}.`);
  }

  return provider;
}

// The endpoints each provider has. The Claude API has only the global one.
const PROVIDER_REGIONS: Record<Provider, readonly string[]> = {
  vertex: VERTEX_REGIONS,
  anthropic: [DEFAULT_REGION],
  bedrock: BEDROCK_REGIONS,
};

/**
 * Throw when `provider` has no endpoint in `region`. `source` names where the
 * region came from, so the message points at the setting to change.
 */
export function checkProviderRegion(provider: Provider, region: string, source: string) {
  const regions = PROVIDER_REGIONS[provider];

  if (regions.includes(region)) return;

  const [only] = regions;
  const choices =
    regions.length === 1
      ? `has one ${only} endpoint. Use region "${only}" or provider "${DEFAULT_PROVIDER}".`
      : `has: ${regions.join(", ")}.`;

  throw new Error(`region "${region}" in ${source} does not apply to provider "${provider}", which ${choices}`);
}

// Where each provider's real bill is.
const BILLING_SOURCES: Record<Provider, string> = {
  vertex: "GCP Billing export",
  anthropic: "Claude Console usage page",
  bedrock: "AWS Cost Explorer",
};

// "A", "A and B", "A, B and C".
export function joinNames(names: readonly string[]) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The names of the bills to check these providers against. They come in
 * PROVIDERS order, so the order of the profiles does not change the text.
 * No providers means the default one.
 */
export function billingSources(providers: readonly Provider[]) {
  const used = PROVIDERS.filter((provider) => providers.includes(provider));
  return (used.length ? used : [DEFAULT_PROVIDER]).map((provider) => BILLING_SOURCES[provider]);
}

// The note under a report.
export function reconcileNote(providers: readonly Provider[]) {
  const sources = billingSources(providers).map((source) => `your ${source}`);
  return `Approximate. Reconcile with ${joinNames(sources)}.`;
}
