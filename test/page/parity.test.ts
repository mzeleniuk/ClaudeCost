import { test } from "node:test";
import assert from "node:assert/strict";

import { bodyHtml, openDashboard } from "./load.ts";

// The DOM the page builds for each URL state. The snapshot was recorded from
// the page before it was split into modules, so a change that moves code but
// not behavior leaves it as is. Do not record it again to make a test pass.
for (const hash of ["", "#range=all", "#range=7d&models=0", "#range=month&projects=1.2&profile=1"]) {
  test(`the page renders the same DOM for ${hash || "no hash"}`, async (t) => {
    const page = await openDashboard(hash);

    try {
      assert.deepEqual(page.errors, []);
      t.assert.snapshot(bodyHtml(page.document));
    } finally {
      await page.close();
    }
  });
}
