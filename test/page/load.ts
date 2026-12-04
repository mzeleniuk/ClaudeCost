import fs from "node:fs";

import { Window } from "happy-dom";

import { renderDashboard } from "../../src/dashboard/render.ts";
import type { DashboardData } from "../../src/types.ts";

const data = JSON.parse(
  fs.readFileSync(new URL("../fixtures/dashboard-data.json", import.meta.url), "utf8"),
) as DashboardData;

// The page for the fixture data, rendered once for all tests in a file.
const html = await renderDashboard(structuredClone(data));

// The fixture data with every profile priced at one provider, rendered like the CLI does.
export function renderForProvider(provider: DashboardData["profiles"][number]["provider"]) {
  const copy = structuredClone(data);
  for (const profile of copy.profiles) profile.provider = provider;

  return renderDashboard(copy);
}

/**
 * Opens a rendered dashboard in happy-dom at the given URL hash, by default
 * the one for the fixture data. happy-dom has no layout and reports a width
 * of 0, which leaves the column charts empty, so every element gets a width
 * of 900 first. Errors thrown by the page are collected in `errors`. The page
 * is our own, so the warning about running scripts in happy-dom is off.
 */
export async function openDashboard(hash = "", page = html) {
  const window = new Window({
    url: `file:///dashboard.html${hash}`,
    width: 1280,
    height: 900,
    settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true },
  });

  Object.defineProperty(window.HTMLElement.prototype, "clientWidth", { get: () => 900 });

  const errors: unknown[] = [];
  window.addEventListener("error", (event) => errors.push("error" in event ? event.error : event));

  window.document.write(page);
  await window.happyDOM.waitUntilComplete();

  return { window, document: window.document, errors, close: () => window.happyDOM.close() };
}

// The page body as a string for snapshots: no scripts, no whitespace between tags.
export function bodyHtml(document: Window["document"]) {
  return document.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, "").replace(/>\s+</g, "><");
}
