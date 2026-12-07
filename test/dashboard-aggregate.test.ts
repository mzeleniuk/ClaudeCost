import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  arraySum,
  byDay,
  byModel,
  groupSum,
  matcher,
  messagesOf,
  sumOf,
  tabulate,
} from "../src/dashboard/page/model/aggregate.ts";
import { createDashboard, withFilters } from "../src/dashboard/page/model/dashboard.ts";
import { toggleRow } from "../src/dashboard/page/model/filters.ts";
import { parseHash } from "../src/dashboard/page/model/hash.ts";
import type { DashboardData } from "../src/types.ts";

const fixture: DashboardData = JSON.parse(
  fs.readFileSync(new URL("fixtures/dashboard-data.json", import.meta.url), "utf8"),
);

// The sample data on its default range, which is the last 30 days.
function open() {
  const base = createDashboard(structuredClone(fixture));

  return withFilters(base, parseHash(base, ""));
}

test("matcher limits rows to the range, and the options turn each limit off", () => {
  const dash = open();

  assert.equal(dash.state.range, "30d");
  assert.equal(sumOf(dash, matcher(dash)).toFixed(2), "608.10");
  assert.equal(sumOf(dash, matcher(dash, { range: false })).toFixed(2), "1883.72");
});

test("matcher applies the model and profile filters", () => {
  const dash = open();
  const history = { range: false };

  const withoutFirst = withFilters(dash, { ...dash.state, modelOn: toggleRow(dash.state.modelOn, 0) });
  assert.equal(sumOf(withoutFirst, matcher(withoutFirst, history)).toFixed(2), "1031.02");
  assert.equal(sumOf(withoutFirst, matcher(withoutFirst, { ...history, models: false })).toFixed(2), "1883.72");

  const secondProfile = withFilters(dash, { ...dash.state, profile: 1 });
  assert.equal(sumOf(secondProfile, matcher(secondProfile, history)).toFixed(2), "668.65");
});

test("groupSum and tabulate split the same total by key", () => {
  const dash = open();
  const pass = matcher(dash, { range: false });
  const perModel = groupSum(dash, pass, byModel(dash), dash.n.models);
  const grid = tabulate(dash, pass, dash.n.days, dash.n.models, byDay(dash), byModel(dash));

  assert.equal(perModel.length, dash.n.models);
  assert.equal(grid.length, dash.n.days * dash.n.models);
  assert.equal(arraySum(perModel).toFixed(2), "1883.72");
  assert.equal(arraySum(grid).toFixed(2), "1883.72");
  assert.equal(perModel[0].toFixed(2), "852.70");
});

test("sumOf adds any column, and arraySum adds any list of numbers", () => {
  const dash = open();

  assert.equal(sumOf(dash, matcher(dash, { range: false }), messagesOf(dash)), 32246);
  assert.equal(arraySum([]), 0);
  assert.equal(arraySum(new Float64Array([1.5, 2.5])), 4);
});
