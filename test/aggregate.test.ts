import assert from "node:assert/strict";
import { test } from "node:test";

import { aggregate } from "../src/aggregate.ts";
import type { UsageEvent, Usage } from "../src/types.ts";

const PRICING = {
  "claude-sonnet-4": {
    input: 3.0,
    output: 15.0,
    cacheWrite: 3.75,
    cacheWrite1h: 6.0,
    cacheRead: 0.3,
  },
};

async function* mockEvents(
  list: (Partial<Omit<UsageEvent, "usage">> & { usage: Partial<Usage> })[],
): AsyncGenerator<UsageEvent> {
  for (const event of list) {
    yield {
      file: "fixture.jsonl",
      ts: null,
      model: "unknown",
      messageId: null,
      requestId: null,
      ...event,
      usage: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, hasCacheBreakdown: false, ...event.usage },
    };
  }
}

test("sums totals across events", async () => {
  const events = mockEvents([
    {
      ts: new Date("2025-01-10"),
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 1_000_000,
        output: 0,
      },
    },
    {
      ts: new Date("2025-01-11"),
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 0,
        output: 1_000_000,
      },
    },
  ]);

  const { total } = await aggregate(events, { pricing: PRICING });
  assert.equal(total.messages, 2);
  assert.equal(total.costUSD, 18.0);
});

test("respects --since filter", async () => {
  const events = mockEvents([
    {
      ts: new Date("2025-01-01"),
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 1_000_000,
        output: 0,
      },
    },
    {
      ts: new Date("2025-01-20"),
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 1_000_000,
        output: 0,
      },
    },
  ]);

  const { total } = await aggregate(events, {
    pricing: PRICING,
    since: new Date("2025-01-15"),
  });

  assert.equal(total.messages, 1);
  assert.equal(total.inputTokens, 1_000_000);
});

test("groups by model", async () => {
  const events = mockEvents([
    {
      ts: null,
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 1_000_000,
        output: 0,
      },
    },
    {
      ts: null,
      model: "claude-opus-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 1_000_000,
        output: 0,
      },
    },
  ]);

  const { groups } = await aggregate(events, {
    pricing: PRICING,
    groupBy: "model",
  });

  assert.equal(groups.size, 2);
  assert.ok(groups.has("claude-sonnet-4"));
});

test("excludes undated events when --since is set", async () => {
  const events = mockEvents([
    {
      ts: null,
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 1_000_000,
        output: 0,
      },
    },
    {
      ts: new Date("2025-01-20"),
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 0,
        hasCacheBreakdown: false,
        input: 1_000_000,
        output: 0,
      },
    },
  ]);

  const { total } = await aggregate(events, {
    pricing: PRICING,
    since: new Date("2025-01-15"),
  });

  assert.equal(total.messages, 1);
  assert.equal(total.inputTokens, 1_000_000);
});

test("--until leaves out events at and after it, and events without a timestamp", async () => {
  const input = (n: number) => ({ cacheRead: 0, cacheWrite: 0, hasCacheBreakdown: false, input: n, output: 0 });

  const events = mockEvents([
    { ts: new Date("2025-01-09"), model: "claude-sonnet-4", usage: input(1_000_000) },
    { ts: new Date("2025-01-10"), model: "claude-sonnet-4", usage: input(2_000_000) },
    { ts: new Date("2025-01-11"), model: "claude-sonnet-4", usage: input(4_000_000) },
    { ts: null, model: "claude-sonnet-4", usage: input(8_000_000) },
  ]);

  const { total } = await aggregate(events, {
    pricing: PRICING,
    since: new Date("2025-01-09"),
    until: new Date("2025-01-11"),
  });

  // The first two events are in [since, until).
  assert.equal(total.messages, 2);
  assert.equal(total.inputTokens, 3_000_000);

  const { total: untilOnly } = await aggregate(
    mockEvents([
      { ts: new Date("2025-01-09"), model: "claude-sonnet-4", usage: input(1_000_000) },
      { ts: null, model: "claude-sonnet-4", usage: input(8_000_000) },
    ]),
    { pricing: PRICING, until: new Date("2025-01-11") },
  );

  assert.equal(untilOnly.messages, 1);
});

test("sums normalized cacheWrite tokens from breakdown", async () => {
  const events = mockEvents([
    {
      ts: null,
      model: "claude-sonnet-4",
      usage: {
        cacheRead: 0,
        cacheWrite: 100,
        cacheWrite1h: 80,
        cacheWrite5m: 20,
        hasCacheBreakdown: true,
        input: 0,
        output: 0,
      },
    },
  ]);

  const { total } = await aggregate(events, { pricing: PRICING });
  assert.equal(total.cacheWriteTokens, 100);
  assert.ok(Math.abs(total.costUSD - (20 * 3.75 + 80 * 6.0) / 1_000_000) < 1e-12);
});
