import { test } from "node:test";
import assert from "node:assert/strict";

import { allOn, showOnly, toggleRow } from "../src/dashboard/page/model/filters.ts";

test("allOn turns every row on", () => {
  assert.deepEqual(allOn(3), [true, true, true]);
  assert.deepEqual(allOn(0), []);
});

test("toggleRow flips one row and returns a new array", () => {
  const on = [true, false, true];
  const next = toggleRow(on, 1);

  assert.deepEqual(next, [true, true, true]);
  assert.deepEqual(toggleRow(on, 0), [false, false, true]);
  assert.notEqual(next, on);
  assert.deepEqual(on, [true, false, true], "the input is left alone");
});

test("showOnly keeps one row on, and doing it again on that row turns everything back on", () => {
  const on = [true, true, false, true];
  const only = showOnly(on, 2);

  assert.deepEqual(only, [false, false, true, false]);
  assert.deepEqual(on, [true, true, false, true], "the input is left alone");
  assert.deepEqual(showOnly(only, 2), [true, true, true, true]);
  // Another row while one is the only one on moves the selection.
  assert.deepEqual(showOnly(only, 0), [true, false, false, false]);
  assert.notEqual(showOnly(only, 2), only);
});
