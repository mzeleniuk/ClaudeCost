/**
 * Vertex AI endpoints that serve Claude, and the pricing keys each one offers.
 * Source: https://cloud.google.com/model-garden/partner-models/pricing
 * (checked 2026-11-05). The global endpoint offers every model.
 *
 * Multi-region ("us", "eu") and regional endpoints cost 10% more than global
 * for Claude 4.5 and later, which covers every model in pricing.config.json.
 * The premium applies to every rate, including long-context rates. Amazon
 * Bedrock charges the same premium outside its global endpoint. Its prices
 * come from https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrockFoundationModels/current/region_index.json
 * (checked 2026-12-01) and are in test/fixtures/bedrock-prices.json.
 */
export const DEFAULT_REGION = "global";

const REGIONAL_MULTIPLIER = 1.1;

export const REGION_MODELS: Record<string, string[]> = {
  us: [
    "claude-haiku-5-5",
    "claude-sonnet-5-5",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5",
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-fable-5",
    "claude-opus-4-8",
    "claude-opus-4-7",
  ],
  eu: [
    "claude-haiku-5-5",
    "claude-sonnet-5-5",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5",
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-fable-5",
    "claude-opus-4-8",
    "claude-opus-4-7",
  ],
  "us-east5": ["claude-opus-4-6", "claude-opus-4-5", "claude-sonnet-4-6", "claude-sonnet-4-5", "claude-haiku-4-5"],
  "europe-west1": [
    "claude-haiku-5-5",
    "claude-opus-4-6",
    "claude-opus-4-5",
    "claude-sonnet-4-6",
    "claude-sonnet-4-5",
    "claude-haiku-4-5",
  ],
  "asia-southeast1": [
    "claude-haiku-5-5",
    "claude-opus-4-6",
    "claude-opus-4-5",
    "claude-sonnet-4-6",
    "claude-sonnet-4-5",
  ],
  "asia-east1": ["claude-haiku-4-5"],
};

// The Vertex AI endpoint names.
export const VERTEX_REGIONS = [DEFAULT_REGION, ...Object.keys(REGION_MODELS)];

/**
 * The geographies Amazon Bedrock routes to, besides global. They are the
 * prefixes of its geographic cross-Region inference profile IDs, such as
 * "us.anthropic.claude-opus-4-6-v1". "us" and "eu" are also Vertex names.
 * A source region outside these, such as sa-east-1, has only global inference.
 * Source: the "Geo inference ID" rows on the AWS model cards for Claude Opus
 * 4.6, Sonnet 4.6 and Haiku 4.5, for example
 * https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-4-5.html
 * (checked 2026-12-01). "in" has a profile for Haiku 4.5 only. The older
 * "apac" prefix is on no card for a current model, so it is not listed.
 */
export const BEDROCK_REGIONS = [DEFAULT_REGION, "us", "eu", "jp", "au", "in"];

/**
 * Every region name of any provider. Which of them a run may use depends on
 * its provider, see checkProviderRegion.
 */
export const REGIONS = [...new Set([...VERTEX_REGIONS, ...BEDROCK_REGIONS])];

// Every key some endpoint lists. Keys outside this set come from a custom
// pricing file, and we cannot tell where Vertex offers them.
const LISTED_KEYS = new Set(Object.values(REGION_MODELS).flat());

// Throw unless `region` is an endpoint of some provider. `source` names where it came from.
export function validateRegion(region: string, source: string) {
  if (!REGIONS.includes(region)) {
    throw new Error(`unknown region "${region}" in ${source}. Use one of: ${REGIONS.join(", ")}.`);
  }

  return region;
}

export function regionMultiplier(region: string) {
  return region === DEFAULT_REGION ? 1 : REGIONAL_MULTIPLIER;
}

// False when Vertex does not list the pricing key at this endpoint. A name Vertex lacks lists nothing to check.
export function regionOffers(region: string, key: string) {
  if (region === DEFAULT_REGION || !LISTED_KEYS.has(key) || !(region in REGION_MODELS)) return true;
  return REGION_MODELS[region].includes(key);
}

// Short label for reports, e.g. "us (+10% over global)".
export function describeRegion(region: string) {
  const premium = Math.round((regionMultiplier(region) - 1) * 100);
  return premium > 0 ? `${region} (+${premium}% over global)` : region;
}
