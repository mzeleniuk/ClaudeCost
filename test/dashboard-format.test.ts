import { test } from "node:test";
import assert from "node:assert/strict";

import { compact, count, pct, plural, usd, usdShort } from "../src/dashboard/page/model/format.ts";

test("usd and usdShort format amounts for tiles and chart labels", () => {
  assert.equal(usd(1883.72), "$1,883.72");
  assert.equal(usd(0), "$0.00");
  assert.equal(usdShort(0.5), "$0.50");
  assert.equal(usdShort(12.4), "$12");
  assert.equal(usdShort(1234), "$1.2k");
  assert.equal(usdShort(12345), "$12k");
});

test("compact shortens token counts", () => {
  assert.equal(compact(999), "999");
  assert.equal(compact(1_500), "1.5K");
  assert.equal(compact(88_100_000), "88.1M");
  assert.equal(compact(2.5e9), "2.50B");
});

test("count and plural group digits and pick the singular for 1", () => {
  assert.equal(count(1_234_567), "1,234,567");
  assert.equal(plural(1, "message"), "1 message");
  assert.equal(plural(1200, "message"), "1,200 messages");
  assert.equal(plural(0, "message"), "0 messages");
});

test("pct rounds shares and marks tiny ones", () => {
  assert.equal(pct(0, 0), "0%");
  assert.equal(pct(1, 10_000), "<0.1%");
  assert.equal(pct(5, 100), "5.0%");
  assert.equal(pct(50, 100), "50%");
  assert.equal(pct(1, 3), "33%");
});
