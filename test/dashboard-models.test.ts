import { test } from "node:test";
import assert from "node:assert/strict";

import { compareVersionsDesc, FAMILIES, parseModel } from "../src/dashboard/page/model/models.ts";

test("dashboard model labels retain dotted versions and strip provider/context suffixes", () => {
  for (const [id, expected] of [
    ["claude-opus-5.5", "Opus 5.5"],
    ["claude-opus-4.5", "Opus 4.5"],
    ["claude-sonnet-4-5[1m]", "Sonnet 4.5"],
    ["claude-sonnet-4.5@20250929[1m]", "Sonnet 4.5"],
    ["anthropic.claude-sonnet-4-5-20250929-v1:0", "Sonnet 4.5"],
    ["claude-opus-5.5-latest", "Opus 5.5"],
    ["claude-mystery", "claude-mystery"],
  ] as const) {
    assert.equal(parseModel(id).name, expected);
  }
});

test("parseModel gives the family and version, and none for an unknown id", () => {
  assert.deepEqual(parseModel("claude-sonnet-4-5@20250929"), { family: "sonnet", version: [4, 5], name: "Sonnet 4.5" });
  assert.deepEqual(parseModel("claude-haiku"), { family: "haiku", version: [], name: "Haiku" });
  assert.deepEqual(parseModel("gpt-4"), { family: null, version: [], name: "gpt-4" });
  assert.deepEqual(FAMILIES, ["opus", "sonnet", "haiku"]);
});

test("compareVersionsDesc sorts the newest version first and treats a missing part as 0", () => {
  assert.ok(compareVersionsDesc([4, 5], [5, 5]) > 0);
  assert.ok(compareVersionsDesc([5, 5], [4, 5]) < 0);
  assert.equal(compareVersionsDesc([5], [5, 0]), 0);
  assert.deepEqual([[4, 5], [5], [5, 5], [4]].sort(compareVersionsDesc), [[5, 5], [5], [4, 5], [4]]);
});
