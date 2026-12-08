import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { stripVTControlCharacters } from "node:util";

import { collectDashboard } from "../src/dashboard/collect.ts";
import { createDashboard, withFilters } from "../src/dashboard/page/model/dashboard.ts";
import { footerLines } from "../src/dashboard/page/model/footer.ts";
import { formatHash, parseHash } from "../src/dashboard/page/model/hash.ts";
import { kpiCells } from "../src/dashboard/page/model/kpis.ts";
import type { RangeId } from "../src/dashboard/page/model/range.ts";
import { surchargeLines } from "../src/report/surcharges.ts";
import type { Provider } from "../src/providers.ts";
import type { DashboardData, DashboardFacts, Surcharges } from "../src/types.ts";

// The page's data setup and tiles, without a DOM. Like the page, it reads the
// hash only when a test says so, and the range starts on "all". `dash` is the
// dashboard for the current filters, built with withFilters as the page does.
function loadApp(data: DashboardData) {
  const base = createDashboard(data);
  let filters = base.state;

  return {
    get dash() {
      return withFilters(base, filters);
    },
    // Sets the filters from a link, as the page does when it loads.
    readHash: (hash: string) => {
      filters = parseHash(base, hash);
    },
    setRange: (range: RangeId) => {
      filters = { ...filters, range };
    },
    renderKpis: () => kpiCells(withFilters(base, filters)).map(({ label, value, sub }) => ({ label, value, sub })),
  };
}

function dashboard(
  since: Date | null = null,
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number; hasCacheBreakdown: boolean } = {
    input: 1_000_000,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    hasCacheBreakdown: false,
  },
  { now = new Date(2026, 2, 13, 18), dates = [new Date(2026, 2, 13, 12)] }: { now?: Date; dates?: Date[] } = {},
) {
  return collectDashboard(
    [
      {
        name: "default",
        provider: "vertex" as const,
        region: "global",
        pricingFile: "pricing.config.json",
        pricing: {
          "claude-opus-5-5": {
            input: 1,
            output: 2,
            cacheWrite: 1.25,
            cacheWrite1h: 2,
            cacheRead: 0.1,
          },
        },
        dirs: ["/projects"],
        events: dates.map((ts, i) => ({
          ts,
          messageId: null,
          requestId: null,
          model: "claude-opus-5.5",
          file: `/projects/foo/session-${i}.jsonl`,
          usage,
        })),
      },
    ],
    {
      now,
      since,
      decodeProject: (folder: string) => ({ folder, label: folder, path: null }),
    },
  );
}

for (const [range, n] of [
  ["7d", 7],
  ["30d", 30],
  ["90d", 90],
] as const) {
  test(`dashboard anchors ${range} and its comparison to the generation date with future usage`, () => {
    const data = dashboard(null, undefined, {
      now: new Date(2026, 2, 13, 23, 30),
      dates: [
        new Date(2026, 2, 14 - 2 * n, 12),
        new Date(2026, 2, 14 - n, 12),
        new Date(2026, 2, 13, 12),
        new Date(2026, 2, 14, 0, 30),
      ],
    });
    const app = loadApp(data);
    app.setRange(range);
    const rows = app.renderKpis();
    const { view } = app.dash;

    assert.equal(data.days[view.lo], data.days[n]);
    assert.equal(data.days[view.hi], "2026-03-13");
    assert.equal(view.hi - view.lo + 1, n);
    assert.equal(rows.find((row) => row.label === "Spent")!.value, "$2.00");
    assert.equal(rows.find((row) => row.label === `vs previous ${range}`)!.sub, "$1.00");

    app.setRange("all");
    assert.equal(app.renderKpis().find((row) => row.label === "Spent")!.value, "$4.00");
  });
}

test("dashboard recent ranges are empty when all usage is dated tomorrow", () => {
  const data = dashboard(null, undefined, {
    now: new Date(2026, 2, 13, 23, 30),
    dates: [new Date(2026, 2, 14, 0, 30)],
  });
  const app = loadApp(data);

  for (const range of ["7d", "30d", "90d", "month"] as const) {
    app.setRange(range);
    assert.equal(app.renderKpis().find((row) => row.label === "Spent")!.value, "$0.00");
    assert.equal(app.dash.view.hi < app.dash.view.lo, true);
  }
});

test("dashboard month to date and its pace leave out tomorrow's usage", () => {
  const app = loadApp(
    dashboard(null, undefined, {
      now: new Date(2026, 2, 13, 23, 30),
      dates: [
        new Date(2026, 1, 28, 12),
        new Date(2026, 2, 1, 12),
        new Date(2026, 2, 13, 12),
        new Date(2026, 2, 14, 0, 30),
      ],
    }),
  );
  app.setRange("month");
  const rows = app.renderKpis();
  const { data, view } = app.dash;

  assert.equal(data.days[view.lo], "2026-03-01");
  assert.equal(data.days[view.hi], "2026-03-13");
  assert.equal(rows.find((row) => row.label === "Spent")!.value, "$2.00");
  assert.equal(rows.find((row) => row.label === "Month-end pace")!.sub, "Month to date $2.00");
});

test("dashboard names its first model from the parsed id", () => {
  const { dash } = loadApp(dashboard());
  assert.equal(dash.modelInfo[0].name, "Opus 5.5");
});

test("dashboard keeps ids with the same parsed name apart", () => {
  const data = dashboard();
  data.models = ["claude-sonnet-4-5", "claude-sonnet-4-5@20250929"];
  const { dash } = loadApp(data);

  assert.equal(dash.modelInfo.map((m) => m.name).join("|"), "claude-sonnet-4-5|claude-sonnet-4-5@20250929");
  assert.notEqual(dash.modelColors[0], dash.modelColors[1]);
});

test("dashboard orders dotted model versions newest first and remaps facts", () => {
  const data = dashboard();
  data.models = ["claude-opus-4.5", "claude-opus-5.5"];
  const { dash } = loadApp(data);
  assert.equal(dash.data.models.join(","), "claude-opus-5.5,claude-opus-4.5");
  assert.equal(dash.F.model[0], 1);
});

test("dashboard replaces month-end pace with the busiest day after a mid-month capture cutoff", () => {
  const rows = loadApp(dashboard(new Date(2026, 2, 10))).renderKpis();
  assert.ok(!rows.some((row) => row.label === "Month-end pace"));
  assert.deepEqual(
    rows.find((row) => row.label === "Busiest day"),
    {
      label: "Busiest day",
      value: "$1.00",
      sub: "Mar 13",
    },
  );
});

test("dashboard retains month-end pace when the complete month is captured", () => {
  for (const since of [null, new Date(2026, 1, 20), new Date(2026, 2, 1)] as const) {
    const rows = loadApp(dashboard(since)).renderKpis();
    assert.deepEqual(
      rows.find((row) => row.label === "Month-end pace"),
      {
        label: "Month-end pace",
        value: "$2.38",
        sub: "Month to date $1.00",
      },
    );
  }
});

test("dashboard shows what caching saved against the uncached price", () => {
  const rows = loadApp(
    dashboard(null, {
      input: 0,
      output: 0,
      cacheRead: 10_000_000,
      cacheWrite: 0,
      hasCacheBreakdown: false,
    }),
  ).renderKpis();
  assert.deepEqual(
    rows.find((row) => row.label.startsWith("Caching")),
    {
      label: "Caching saved",
      value: "$9.00",
      sub: "90% off the uncached price",
    },
  );
});

test("dashboard shows what caching cost when cache writes outweigh reads", () => {
  const rows = loadApp(
    dashboard(null, {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 1_000_000,
      hasCacheBreakdown: false,
    }),
  ).renderKpis();
  assert.deepEqual(
    rows.find((row) => row.label.startsWith("Caching")),
    {
      label: "Caching cost",
      value: "$0.25",
      sub: "25% over the uncached price",
    },
  );
});

test("dashboard shows nothing saved when there is no caching", () => {
  const rows = loadApp(dashboard()).renderKpis();
  assert.deepEqual(
    rows.find((row) => row.label.startsWith("Caching")),
    {
      label: "Caching saved",
      value: "$0.00",
      sub: "0% off the uncached price",
    },
  );
});

test("the sample fixture matches the collected data shape and renders its KPIs", () => {
  const fixture: DashboardData = JSON.parse(
    fs.readFileSync(new URL("fixtures/dashboard-data.json", import.meta.url), "utf8"),
  );
  const collected = dashboard();
  assert.deepEqual(Object.keys(fixture).sort(), Object.keys(collected).sort());
  assert.deepEqual(Object.keys(fixture.facts).sort(), Object.keys(collected.facts).sort());
  assert.deepEqual(Object.keys(fixture.sessions).sort(), Object.keys(collected.sessions).sort());
  assert.deepEqual(Object.keys(fixture.warnings).sort(), Object.keys(collected.warnings).sort());

  const rows = loadApp(fixture).renderKpis();
  const total = fixture.facts.cost.reduce((sum, cost) => sum + cost, 0);
  const usd = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  });
  assert.equal(rows.find((row) => row.label === "Spent")!.value, usd.format(total));
  for (const row of rows) assert.doesNotMatch(`${row.value} ${row.sub}`, /NaN|undefined/, row.label);
});

test("dashboard checks the capture cutoff in the data timezone, including sub-minute cutoffs", () => {
  for (const [since, hasPace] of [
    ["2026-03-01T04:59:59.999Z", true],
    ["2026-03-01T05:00:00.000Z", true],
    ["2026-03-01T05:00:00.001Z", false],
    ["2026-03-01T05:00:01.000Z", false],
    ["2026-03-01T05:01:00.000Z", false],
  ] as const) {
    const data = dashboard();
    data.timezone = "America/New_York";
    data.generatedAt = "2026-03-13T12:00:00Z";
    data.since = since;
    const rows = loadApp(data).renderKpis();
    assert.equal(
      rows.some((row) => row.label === "Month-end pace"),
      hasPace,
      since,
    );
  }
});

for (const { range, days, midnightOffset } of [
  { range: "7d", days: 14, midnightOffset: "05:00" },
  { range: "30d", days: 60, midnightOffset: "05:00" },
  { range: "90d", days: 180, midnightOffset: "04:00" },
  { range: "month", days: 41, midnightOffset: "05:00" },
] as const) {
  test(`dashboard compares ${range} only when the previous period is fully captured`, () => {
    const data = dashboard();
    data.timezone = "America/New_York";
    data.generatedAt = "2026-03-13T22:00:00.000Z";
    data.days = Array.from({ length: days }, (_, i) =>
      new Date(Date.UTC(2026, 2, 14 - days + i)).toISOString().slice(0, 10),
    );
    // The captured previous period costs $1 and the current one costs $10.
    for (const [key, values] of Object.entries(data.facts)) {
      data.facts[key as keyof DashboardFacts] = [values[0], values[0]];
    }
    data.facts.day = [0, days - 1];
    data.facts.input = [1_000_000, 10_000_000];
    data.facts.cost = data.facts.costInput = data.facts.uncachedCost = [1, 10];
    data.sessions.firstDay = [0];
    data.sessions.lastDay = [days - 1];

    const midnight = new Date(`${data.days[0]}T${midnightOffset}:00.000Z`);
    const label = range === "month" ? "vs previous month" : `vs previous ${range}`;

    for (const [since, comparable] of [
      [null, true],
      [new Date(midnight.getTime() - 1).toISOString(), true],
      [midnight.toISOString(), true],
      [new Date(midnight.getTime() + 1).toISOString(), false],
      [new Date(midnight.getTime() + 12 * 60 * 60 * 1000).toISOString(), false],
    ] as const) {
      data.since = since;
      const app = loadApp(data);
      app.setRange(range);
      const rows = app.renderKpis();
      assert.equal(
        rows.some((row) => row.label === label),
        comparable,
        String(since),
      );
      assert.equal(rows.find((row) => row.label === "Spent")!.value, "$10.00");
      if (comparable) assert.equal(rows.find((row) => row.label === label)!.sub, "$1.00");
    }
  });
}

// Usage 60 days back, 30 days back and on the generation day, so the last 30
// days and the 30 before them both have spend.
const recent = () =>
  dashboard(null, undefined, {
    now: new Date(2026, 2, 13, 23, 30),
    dates: [new Date(2026, 2, 14 - 60, 12), new Date(2026, 2, 14 - 30, 12), new Date(2026, 2, 13, 12)],
  });

// Usage only 90 and 100 days back, so the last 30 days are empty.
const stale = () =>
  dashboard(null, undefined, {
    now: new Date(2026, 2, 13, 23, 30),
    dates: [new Date(2026, 2, 14 - 100, 12), new Date(2026, 2, 14 - 90, 12)],
  });

test("dashboard opens on 30 days when there is recent usage, and shows the change from the 30 before", () => {
  const app = loadApp(recent());

  app.readHash("");
  assert.equal(app.dash.defaultRange, "30d");
  assert.equal(app.dash.state.range, "30d");

  const rows = app.renderKpis();

  assert.equal(rows.find((row) => row.label === "Spent")!.value, "$2.00");
  assert.equal(rows.find((row) => row.label === "vs previous 30d")!.sub, "$1.00");
});

test("dashboard opens on all history when the last 30 days have no usage", () => {
  const app = loadApp(stale());

  app.readHash("");
  assert.equal(app.dash.defaultRange, "all");
  assert.equal(app.dash.state.range, "all");
  assert.equal(app.renderKpis().find((row) => row.label === "Spent")!.value, "$2.00");
});

test("dashboard reads the range from the link and falls back to the default", () => {
  for (const [hash, range] of [
    ["", "30d"],
    ["#range=all", "all"],
    ["#range=7d", "7d"],
    ["#range=month", "month"],
    ["#range=yesterday", "30d"],
    ["#range=", "30d"],
    ["#profile=0", "30d"],
  ]) {
    const app = loadApp(recent());

    app.readHash(hash);
    assert.equal(app.dash.state.range, range, hash);
  }
});

test("dashboard leaves the default range out of the link and keeps any other, all included", () => {
  const app = loadApp(recent());
  let hash = "";

  app.readHash(hash);

  for (const [range, expected] of [
    ["30d", ""],
    ["all", "#range=all"],
    ["7d", "#range=7d"],
    ["30d", ""],
  ] as const) {
    app.setRange(range);
    hash = formatHash(app.dash, hash);
    assert.equal(hash, expected, range);
  }

  // The choice survives a reload of the link.
  app.setRange("all");
  hash = formatHash(app.dash, hash);

  const reloaded = loadApp(recent());

  reloaded.readHash(hash);
  assert.equal(reloaded.dash.state.range, "all");
});

test("dashboard writes 30 days to the link when the default is all history", () => {
  const app = loadApp(stale());
  let hash = "";

  app.readHash(hash);

  for (const [range, expected] of [
    ["all", ""],
    ["30d", "#range=30d"],
  ] as const) {
    app.setRange(range);
    hash = formatHash(app.dash, hash);
    assert.equal(hash, expected, range);
  }
});

test("dashboard keeps other link settings when the range changes", () => {
  const app = loadApp(recent());

  app.readHash("#profile=0&theme=light");
  app.setRange("all");

  const params = new URLSearchParams(formatHash(app.dash, "#profile=0&theme=light").slice(1));

  assert.equal(params.get("range"), "all");
  assert.equal(params.get("profile"), "0");
  assert.equal(params.get("theme"), "light");
});

test("the footer names each provider's bill once, in the fixed order, whatever order the profiles come in", () => {
  const source = (provider: Provider) => ({
    name: provider,
    provider,
    region: "global",
    pricingFile: "pricing.config.json",
  });

  // The paragraphs the page fills into #foot.
  const render = (providers: Provider[]) =>
    footerLines(createDashboard({ ...dashboard(), profiles: providers.map(source) }));

  const bills = "the GCP Billing export, the Claude Console usage page and the AWS Cost Explorer";

  for (const order of [
    ["vertex", "anthropic", "bedrock"],
    ["bedrock", "vertex", "anthropic"],
    ["anthropic", "bedrock", "vertex"],
    ["bedrock", "anthropic", "vertex", "bedrock"],
  ] as const) {
    const [meta, note] = render([...order]);

    assert.ok(note.includes(`Check ${bills} for real numbers.`), `${order.join()}: ${note}`);
    assert.match(meta, /Provider [a-z, ]+ · Region global/, order.join());
  }

  assert.match(render(["bedrock"])[1], /Check the AWS Cost Explorer for real numbers\./);
  assert.match(
    render(["bedrock", "vertex"])[1],
    /Check the GCP Billing export and the AWS Cost Explorer for real numbers\./,
  );
  assert.match(render([])[1], /Check the GCP Billing export for real numbers\./);
});

test("the footer says what each charge added, in the words of the text report", () => {
  const render = (surcharges: Surcharges | undefined) =>
    footerLines(
      createDashboard({ ...dashboard(), warnings: { ...dashboard().warnings, ...(surcharges && { surcharges }) } }),
    );

  const surcharges: Surcharges = {
    fast: { messages: 2, usd: 58.4 },
    usGeo: { messages: 1, usd: 8.76 },
    webSearch: { searches: 1, usd: 0.01 },
    fastWithoutMode: ["claude-sonnet-5-5"],
  };

  const page = render(surcharges);

  // Every line of the text report appears on the page, with the same words and figures.
  for (const line of surchargeLines(surcharges)) {
    const text = stripVTControlCharacters(line).trim();
    if (!text || text.startsWith("claude-")) continue;

    const wanted = text.startsWith("⚠") ? text.replace("⚠ ", "") : text;

    assert.ok(
      page.some((paragraph) => paragraph.startsWith(wanted.replace(/ Priced at the standard rate$/, ""))),
      `the footer has: ${wanted}`,
    );
  }

  assert.ok(page.includes("Web search added $0.01 for 1 search."));
  assert.ok(page.some((paragraph) => paragraph.endsWith("claude-sonnet-5-5")));

  // No charge, no line.
  assert.ok(render(undefined).every((paragraph) => !/added|Marked fast/.test(paragraph)));
});
