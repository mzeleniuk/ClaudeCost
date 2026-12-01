/**
 * Charges the Claude API adds on top of a request's token rates. Fast mode and
 * US-only inference scale every rate, and a web search costs a fixed amount.
 * Amazon Bedrock, and Vertex AI when Google manages the model, set their own
 * regional prices, see regions.ts, and have no inference_geo. The charges are
 * not priced for them here. Vertex AI with an Anthropic-managed model does
 * have inference_geo and fast mode at Anthropic's prices, and is not priced
 * either, because this tool has no way to tell the two apart.
 * Source: https://platform.claude.com/docs/en/about-claude/pricing
 * (checked 2026-12-01).
 */

// Fast mode costs twice the standard rate on every token kind, caches included.
export const FAST_MULTIPLIER = 2;

// inference_geo "us" costs 10% more on every token kind, including long-context rates.
export const US_GEO_MULTIPLIER = 1.1;

// Dollars for one web search, which is $10 per 1,000 searches.
export const WEB_SEARCH_USD = 0.01;

/**
 * The pricing keys of the models that have fast mode on the Claude API.
 * Claude Opus 5 is a research preview, so its fast requests may need a beta
 * header. A fast request to any other model fails at the API, so a transcript
 * never has one. If a line says "fast" for another model anyway, it is priced
 * at the standard rate, and the report names the model.
 */
export const FAST_MODELS: readonly string[] = ["claude-fable-5-2", "claude-opus-5-5", "claude-opus-5"];
