import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { createDashboard, withFilters } from "../src/dashboard/page/model/dashboard.ts";
import { formatHash, parseHash, readActive } from "../src/dashboard/page/model/hash.ts";
import type { DashboardData } from "../src/types.ts";

const fixture: DashboardData = JSON.parse(
  fs.readFileSync(new URL("fixtures/dashboard-data.json", import.meta.url), "utf8"),
);

test("readActive turns on the listed indices only", () => {
  const params = (text: string) => new URLSearchParams(text);

  assert.deepEqual(readActive(params("models=0.2"), "models", 4), [true, false, true, false]);
  // A missing key means all on, an empty value means all off.
  assert.deepEqual(readActive(params(""), "models", 3), [true, true, true]);
  assert.deepEqual(readActive(params("models="), "models", 3), [false, false, false]);
  // A value with no valid index shows everything rather than nothing.
  assert.deepEqual(readActive(params("models=9.x"), "models", 3), [true, true, true]);
});

test("parseHash reads the range, profile and filters, and returns new arrays", () => {
  const dash = createDashboard(structuredClone(fixture));
  const hash = "#range=month&models=1.2&projects=0&profile=1";
  const filters = parseHash(dash, hash);

  assert.equal(filters.range, "month");
  assert.equal(filters.profile, 1);
  assert.deepEqual(filters.modelOn, [false, true, true, false, false, false]);
  assert.deepEqual(filters.projectOn, [true, false, false, false, false, false]);

  const again = parseHash(dash, hash);

  assert.notEqual(again.modelOn, filters.modelOn, "each call makes new arrays");
  assert.notEqual(again.projectOn, filters.projectOn);
  assert.notEqual(filters.modelOn, dash.state.modelOn, "the dashboard is left alone");
  assert.ok(dash.state.modelOn.every(Boolean));
});

test("parseHash ignores a range, profile or index the data does not have", () => {
  const dash = createDashboard(structuredClone(fixture));
  const filters = parseHash(dash, "#range=zzz&profile=9&models=99");

  assert.equal(filters.range, dash.defaultRange);
  assert.equal(filters.profile, -1);
  assert.ok(filters.modelOn.every(Boolean));
});

test("formatHash leaves out what the state does not change and keeps other keys", () => {
  const dash = createDashboard(structuredClone(fixture));
  const open = (hash: string) => withFilters(dash, parseHash(dash, hash));

  assert.equal(formatHash(open(""), ""), "");

  const filtered = open("#range=month&models=1.2&projects=0&profile=1");

  assert.equal(formatHash(filtered, ""), "#range=month&profile=1&models=1.2&projects=0");
  assert.equal(formatHash(filtered, "#theme=light"), "#theme=light&range=month&profile=1&models=1.2&projects=0");
});

test("withFilters sets the state and the view for the range, and leaves the base alone", () => {
  const base = createDashboard(structuredClone(fixture));
  const all = withFilters(base, { ...base.state, range: "all" });
  const week = withFilters(base, { ...base.state, range: "7d" });

  assert.equal(all.state.range, "all");
  assert.deepEqual(all.view, { lo: 0, hi: base.n.days - 1 });
  assert.equal(week.view.hi - week.view.lo + 1, 7);
  assert.equal(all.F, base.F, "the fixed part is shared");
  assert.deepEqual(base.view, { lo: 0, hi: -1 });
});
