import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { createDashboard } from "../src/dashboard/page/model/dashboard.ts";
import { formatHash, readActive, readHash } from "../src/dashboard/page/model/hash.ts";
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

test("readHash sets the range, profile and filters, and keeps the arrays it started with", () => {
  const dash = createDashboard(structuredClone(fixture));
  const { modelOn, projectOn } = dash.state;

  readHash(dash, "#range=month&models=1.2&projects=0&profile=1");

  assert.equal(dash.state.range, "month");
  assert.equal(dash.state.profile, 1);
  assert.deepEqual(dash.state.modelOn, [false, true, true, false, false, false]);
  assert.deepEqual(dash.state.projectOn, [true, false, false, false, false, false]);
  assert.equal(dash.state.modelOn, modelOn, "the sidebar rows hold on to this array");
  assert.equal(dash.state.projectOn, projectOn);
});

test("readHash ignores a range, profile or index the data does not have", () => {
  const dash = createDashboard(structuredClone(fixture));

  readHash(dash, "#range=zzz&profile=9&models=99");

  assert.equal(dash.state.range, dash.defaultRange);
  assert.equal(dash.state.profile, -1);
  assert.ok(dash.state.modelOn.every(Boolean));
});

test("formatHash leaves out what the state does not change and keeps other keys", () => {
  const dash = createDashboard(structuredClone(fixture));

  readHash(dash, "");
  assert.equal(formatHash(dash, ""), "");

  readHash(dash, "#range=month&models=1.2&projects=0&profile=1");
  assert.equal(formatHash(dash, ""), "#range=month&profile=1&models=1.2&projects=0");
  assert.equal(formatHash(dash, "#theme=light"), "#theme=light&range=month&profile=1&models=1.2&projects=0");
});
