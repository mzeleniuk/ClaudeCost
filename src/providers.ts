import { DEFAULT_REGION, REGIONS } from "./regions.ts";

/**
 * Billing backends claude-cost can price usage for. Both use the rates in
 * pricing.config.json: Vertex AI's global endpoint and the Claude API charge
 * the same list prices. Vertex AI adds regional endpoints on top.
 */
export const PROVIDERS = ["vertex", "anthropic"] as const;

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

// Vertex AI has endpoints in several regions. The Claude API has only the global one.
function providerRegions(provider: Provider): readonly string[] {
  return provider === "vertex" ? REGIONS : [DEFAULT_REGION];
}

/**
 * Throw when `provider` has no endpoint in `region`. `source` names where the
 * region came from, so the message points at the setting to change.
 */
export function checkProviderRegion(provider: Provider, region: string, source: string) {
  if (providerRegions(provider).includes(region)) return;

  throw new Error(
    `region "${region}" in ${source} does not apply to provider "${provider}", which has one ${DEFAULT_REGION} endpoint. ` +
      `Use region "${DEFAULT_REGION}" or provider "${DEFAULT_PROVIDER}".`,
  );
}

// Where each provider's real bill is.
const BILLING_SOURCES: Record<Provider, string> = {
  vertex: "GCP Billing export",
  anthropic: "Claude Console usage page",
};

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
  return `Approximate. Reconcile with ${sources.join(" and ")}.`;
}
