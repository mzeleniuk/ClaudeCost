import { test } from "node:test";
import assert from "node:assert/strict";

import type { HTMLButtonElement, HTMLElement } from "happy-dom";

import { openDashboard, renderForProvider } from "./load.ts";

test("the All range tab sets the range, the Spent tile and aria-pressed", async () => {
  const { window, document, errors, close } = await openDashboard();

  try {
    const spent = () => document.querySelector("#kpis .kpi-value")?.textContent;
    const tabs = [...document.querySelectorAll<HTMLButtonElement>("#range-tabs button")];
    const all = tabs.find((tab) => tab.textContent === "All");
    assert.ok(all, "the range tabs have an All tab");

    assert.equal(spent(), "$608.10");
    all.click();

    assert.equal(window.location.hash, "#range=all");
    assert.equal(spent(), "$1,883.72");
    assert.equal(all.getAttribute("aria-pressed"), "true");
    assert.equal(
      tabs.filter((tab) => tab.getAttribute("aria-pressed") === "true").length,
      1,
      "only one range tab is pressed",
    );
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("clicking a model row in the sidebar filters to the other models", async () => {
  const { window, document, errors, close } = await openDashboard();

  try {
    const reset = document.querySelector<HTMLButtonElement>("#reset-models");
    assert.ok(reset?.hidden, "Reset starts hidden");

    document.querySelector<HTMLElement>("#side-models .side-row")?.click();

    assert.equal(new URLSearchParams(window.location.hash.slice(1)).get("models"), "1.2.3.4.5");
    assert.match(document.querySelector("#count-models")?.textContent ?? "", /5 of 6/);
    assert.equal(reset.hidden, false);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("Filters opens the sidebar and Escape closes it", async () => {
  const { window, document, errors, close } = await openDashboard();

  try {
    const sidebar = document.querySelector("#sidebar");
    assert.ok(sidebar);
    assert.equal(sidebar.hasAttribute("data-open"), false);

    document.querySelector<HTMLElement>("#filters-open")?.click();
    assert.equal(sidebar.hasAttribute("data-open"), true);

    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(sidebar.hasAttribute("data-open"), false);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("a hashchange to another range renders that range", async () => {
  const { window, document, errors, close } = await openDashboard();

  try {
    const spent = () => document.querySelector("#kpis .kpi-value")?.textContent;
    assert.equal(spent(), "$608.10");

    window.location.hash = "#range=all";
    window.dispatchEvent(new window.HashChangeEvent("hashchange"));

    assert.equal(spent(), "$1,883.72");
    assert.equal(document.querySelector('#range-tabs button[aria-pressed="true"]')?.textContent, "All");
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("the footer names the bill of the provider in the data", async () => {
  for (const [provider, bill] of [
    ["vertex", "GCP Billing export"],
    ["anthropic", "Claude Console usage page"],
    ["bedrock", "AWS Cost Explorer"],
  ] as const) {
    const { document, errors, close } = await openDashboard("", await renderForProvider(provider));

    try {
      const note = [...document.querySelectorAll("#foot p")]
        .map((p) => p.textContent)
        .find((text) => text.startsWith("Estimates"));
      assert.equal(note, `Estimates priced from local transcripts. Check the ${bill} for real numbers.`, provider);
      assert.deepEqual(errors, []);
    } finally {
      await close();
    }
  }
});
