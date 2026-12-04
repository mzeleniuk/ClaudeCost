import { test } from "node:test";
import assert from "node:assert/strict";

import {
  axisUsd,
  barPath,
  calendarCell,
  clamp,
  heatFill,
  heatLevels,
  niceTicks,
  r2,
} from "../src/dashboard/page/model/scales.ts";

test("dashboard chart ticks and labels stay distinct for small spending amounts", () => {
  for (const max of [0.000001, 0.005, 0.01, 0.015, 0.02, 0.025, 0.04, 1, 1234] as const) {
    const { ticks, step } = niceTicks(max);
    const labels = ticks.map((tick) => axisUsd(tick, step));

    assert.equal(ticks[0], 0);
    assert.ok(ticks.at(-1)! >= max);
    assert.ok(ticks.every((tick, i) => i === 0 || tick > ticks[i - 1]));
    assert.equal(new Set(labels).size, labels.length);
    assert.ok(labels.every((label) => !/NaN|Infinity/.test(label)));
  }
});

test("niceTicks has a default scale for no spend, and axisUsd shortens thousands", () => {
  assert.deepEqual(niceTicks(0), { ticks: [0, 1], step: 1 });
  assert.deepEqual(niceTicks(1234), { ticks: [0, 500, 1000, 1500], step: 500 });
  assert.equal(axisUsd(2500, 500), "$2.5k");
  assert.equal(axisUsd(0.5, 0.5), "$0.50");
  assert.equal(axisUsd(5, 5), "$5");
});

test("r2 and clamp round and limit numbers", () => {
  assert.equal(r2(1.234), 1.23);
  assert.equal(r2(1.236), 1.24);
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
});

test("barPath rounds the top corners only when there is room", () => {
  assert.equal(barPath(0, 0, 10, 20, 2), "M0,20V2Q0,0 2,0H8Q10,0 10,2V20z");
  assert.equal(barPath(0, 0, 10, 20, 0), "M0,0h10v20h-10z");
});

test("heatLevels maps spend to 0 or a level from 1 to 5 by quintile", () => {
  const level = heatLevels([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  assert.deepEqual([0, 1, 2, 5, 9, 10, 11].map(level), [0, 1, 1, 2, 4, 5, 5]);
  assert.equal(heatFill(0), "var(--line)");
  assert.equal(heatFill(3), "var(--heat-3)");
});

test("calendarCell fits the weeks into the panel between 9 and 16 pixels", () => {
  assert.equal(calendarCell(900, 20), 16);
  assert.equal(calendarCell(100, 40), 9);
  assert.equal(calendarCell(5000, 0), 16);
});
