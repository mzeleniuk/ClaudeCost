import { surchargeBreakdown } from "./pricing.ts";
import type { Price, Surcharges, TokenCounts, Totals, UsageEvent } from "./types.ts";

// Token and cost totals for a group of messages.
export function emptyTotals(): Totals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    costUSD: 0,
    messages: 0,
  };
}

// Add one message's normalized usage and cost to `totals`.
export function addUsage(totals: Totals, usage: TokenCounts, cost: number) {
  totals.inputTokens += usage.input;
  totals.outputTokens += usage.output;
  totals.cacheWriteTokens += usage.cacheWrite;
  totals.cacheReadTokens += usage.cacheRead;
  totals.costUSD += cost;
  totals.messages += 1;
}

// Sum several totals into a new one.
export function sumTotals(list: Totals[]) {
  const sum = emptyTotals();
  const keys = Object.keys(sum) as (keyof Totals)[];

  for (const totals of list) {
    for (const key of keys) sum[key] += totals[key];
  }

  return sum;
}

// Surcharge totals with nothing in them yet.
export function emptySurcharges(): Surcharges {
  return {
    fast: { messages: 0, usd: 0 },
    fastWithoutMode: [],
    usGeo: { messages: 0, usd: 0 },
    webSearch: { searches: 0, usd: 0 },
  };
}

// True when the scan had any Claude API charge beyond the token rates.
export function hasSurcharges({ fast, usGeo, webSearch, fastWithoutMode }: Surcharges) {
  return fast.messages > 0 || usGeo.messages > 0 || webSearch.searches > 0 || fastWithoutMode.length > 0;
}

// Add what one event's charges added to `into`.
export function addSurcharges(into: Surcharges, price: Price, event: UsageEvent) {
  const extra = surchargeBreakdown(price, event.usage);
  const { usage } = event;

  if (extra.fast > 0) {
    into.fast.messages += 1;
    into.fast.usd += extra.fast;
  }

  if (extra.usGeo > 0) {
    into.usGeo.messages += 1;
    into.usGeo.usd += extra.usGeo;
  }

  if (extra.webSearch > 0) {
    into.webSearch.searches += usage.webSearches ?? 0;
    into.webSearch.usd += extra.webSearch;
  }

  if (extra.fastWithoutMode && !into.fastWithoutMode.includes(event.model)) into.fastWithoutMode.push(event.model);
}

// Sum several scans' surcharges into one, or undefined when none had any.
export function sumSurcharges(list: (Surcharges | undefined)[]): Surcharges | undefined {
  const sum = emptySurcharges();

  for (const item of list) {
    if (!item) continue;

    sum.fast.messages += item.fast.messages;
    sum.fast.usd += item.fast.usd;
    sum.usGeo.messages += item.usGeo.messages;
    sum.usGeo.usd += item.usGeo.usd;
    sum.webSearch.searches += item.webSearch.searches;
    sum.webSearch.usd += item.webSearch.usd;

    for (const model of item.fastWithoutMode) if (!sum.fastWithoutMode.includes(model)) sum.fastWithoutMode.push(model);
  }

  return hasSurcharges(sum) ? sum : undefined;
}
