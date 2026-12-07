import fs from "node:fs";

import { type Element, Window } from "happy-dom";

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

// The fixture data with `count` projects, which the fact rows and sessions use in turn.
export function renderWithProjects(count: number) {
  const copy = structuredClone(data);

  for (let i = copy.projects.length; i < count; i++) {
    copy.projects.push({
      label: `project-${i + 1}`,
      folder: `-Users-dev-Work-project-${i + 1}`,
      path: `/Users/dev/Work/project-${i + 1}`,
    });
  }

  copy.facts.project = copy.facts.project.map((_, i) => i % count);
  copy.sessions.project = copy.sessions.project.map((_, i) => i % count);

  return renderDashboard(copy);
}

// The fixture data with its first profile only, so the page has no profile tabs.
export function renderWithOneProfile() {
  const copy = structuredClone(data);

  copy.profiles = copy.profiles.slice(0, 1);
  copy.facts.profile = copy.facts.profile.map(() => 0);
  copy.sessions.profile = copy.sessions.profile.map(() => 0);

  return renderDashboard(copy);
}

// Waits one timer tick, so the components that re-render a microtask after a change have drawn.
export function settle() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

// The width of each open page, by window. The element prototype is shared by all windows, so one getter reads them all.
const widths = new WeakMap<object, number>();

function clientWidth(this: Element) {
  const view = this.ownerDocument.defaultView;
  return (view && widths.get(view)) || 900;
}

type ResizeCallback = (entries: { target: Element; contentRect: { width: number } }[]) => void;

/**
 * Opens a rendered dashboard in happy-dom at the given URL hash, by default
 * the one for the fixture data, and waits for its first draw. happy-dom has
 * no layout and reports a width of 0, which leaves the column charts empty,
 * so every element gets a width of 900 first. `resize` changes that width and
 * tells the page's resize observers, as a browser does when the window changes
 * size. Errors thrown by the page are collected in `errors`. The page is our
 * own, so the warning about running scripts in happy-dom is off.
 */
export async function openDashboard(hash = "", page = html) {
  const window = new Window({
    url: `file:///dashboard.html${hash}`,
    width: 1280,
    height: 900,
    settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true },
  });

  widths.set(window, 900);
  Object.defineProperty(window.HTMLElement.prototype, "clientWidth", { get: clientWidth, configurable: true });

  const observed = new Set<{ callback: ResizeCallback; target: Element }>();

  class ResizeObserver {
    callback: ResizeCallback;

    constructor(callback: ResizeCallback) {
      this.callback = callback;
    }

    observe(target: Element) {
      observed.add({ callback: this.callback, target });
    }

    unobserve(target: Element) {
      for (const entry of observed) if (entry.target === target) observed.delete(entry);
    }

    disconnect() {
      for (const entry of observed) if (entry.callback === this.callback) observed.delete(entry);
    }
  }

  Object.defineProperty(window, "ResizeObserver", { value: ResizeObserver, configurable: true });

  const errors: unknown[] = [];
  window.addEventListener("error", (event) => errors.push("error" in event ? event.error : event));

  window.document.write(page);
  await window.happyDOM.waitUntilComplete();
  await settle();

  const resize = async (next: number) => {
    widths.set(window, next);
    for (const { callback, target } of observed) callback([{ target, contentRect: { width: next } }]);

    await window.happyDOM.waitUntilComplete();
    await settle();
  };

  return { window, document: window.document, errors, resize, close: () => window.happyDOM.close() };
}
