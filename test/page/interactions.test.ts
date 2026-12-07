import { test } from "node:test";
import assert from "node:assert/strict";

import type { HTMLButtonElement, HTMLElement } from "happy-dom";

import { openDashboard, renderForProvider, renderWithOneProfile, renderWithProjects, settle } from "./load.ts";

type Page = Awaited<ReturnType<typeof openDashboard>>;

// Runs a test on an open page, then checks that the page threw nothing and closes it.
async function withPage(run: (page: Page) => Promise<void>, hash = "", html?: string) {
  const page = await openDashboard(hash, html);

  try {
    await run(page);
    assert.deepEqual(page.errors, []);
  } finally {
    await page.close();
  }
}

function find(page: Page, selector: string, n = 0) {
  const el = page.document.querySelectorAll<HTMLElement>(selector)[n];
  assert.ok(el, `the page has no element ${n} for ${selector}`);

  return el;
}

const text = (page: Page, selector: string) => page.document.querySelector(selector)?.textContent;

async function click(page: Page, selector: string, n = 0, init: { altKey?: boolean; clientX?: number } = {}) {
  find(page, selector, n).dispatchEvent(new page.window.MouseEvent("click", { bubbles: true, ...init }));
  await settle();
}

async function dblclick(page: Page, selector: string, n = 0) {
  find(page, selector, n).dispatchEvent(new page.window.MouseEvent("dblclick", { bubbles: true }));
  await settle();
}

async function press(page: Page, key: string) {
  page.document.dispatchEvent(new page.window.KeyboardEvent("keydown", { key, bubbles: true }));
  await settle();
}

async function point(page: Page, type: "pointermove" | "pointerleave", selector: string, n = 0, clientX = 0) {
  find(page, selector, n).dispatchEvent(new page.window.PointerEvent(type, { bubbles: true, clientX, clientY: 100 }));
  await settle();
}

async function hashchange(page: Page, hash: string) {
  page.window.location.hash = hash;
  page.window.dispatchEvent(new page.window.HashChangeEvent("hashchange"));
  await settle();
}

const pressed = (page: Page, selector: string) =>
  [...page.document.querySelectorAll(selector)].map((row) => row.getAttribute("aria-pressed"));

const tip = (page: Page) => find(page, "#tooltip");
const tipTitle = (page: Page) => text(page, "#tooltip .tip-head span");
const CHARTS = ["#chart-daily", "#chart-monthly", "#chart-agents", "#heat-days", "#heat-hours"];

test("the All range tab sets the range, the Spent tile and aria-pressed", async () => {
  const { window, document, errors, close } = await openDashboard();

  try {
    const spent = () => document.querySelector("#kpis .kpi-value")?.textContent;
    const tabs = [...document.querySelectorAll<HTMLButtonElement>("#range-tabs button")];
    const all = tabs.find((tab) => tab.textContent === "All");
    assert.ok(all, "the range tabs have an All tab");

    assert.equal(spent(), "$608.10");
    all.click();
    await settle();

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
    await settle();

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
    await settle();
    assert.equal(sidebar.hasAttribute("data-open"), true);

    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    await settle();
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
    await settle();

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

test("the range and profile tabs set the filters, press themselves and write the link", async () => {
  await withPage(async (page) => {
    const spent = () => text(page, "#kpis .kpi-value");
    const tabs = () => pressed(page, "#range-tabs button");

    assert.equal(page.window.location.hash, "", "loading does not write the link");
    assert.deepEqual(tabs(), ["false", "true", "false", "false", "false"]);

    await click(page, "#range-tabs button", 0);
    assert.equal(page.window.location.hash, "#range=7d");
    assert.deepEqual(tabs(), ["true", "false", "false", "false", "false"]);

    await click(page, "#range-tabs button", 3);
    assert.equal(page.window.location.hash, "#range=month");

    await click(page, "#range-tabs button", 1);
    assert.equal(page.window.location.hash, "", "the default range leaves the link");
    assert.equal(spent(), "$608.10");

    assert.deepEqual(pressed(page, "#profile-tabs button"), ["true", "false", "false"]);
    await click(page, "#profile-tabs button", 2);
    assert.equal(page.window.location.hash, "#profile=1");
    assert.deepEqual(pressed(page, "#profile-tabs button"), ["false", "false", "true"]);
    assert.notEqual(spent(), "$608.10");

    await click(page, "#profile-tabs button", 0);
    assert.equal(page.window.location.hash, "");
    assert.equal(spent(), "$608.10");
  });
});

test("a click toggles a row, and alt-click or double-click shows only that row", async () => {
  await withPage(async (page) => {
    const rows = (selector: string) => pressed(page, selector);
    const hash = () => new URLSearchParams(page.window.location.hash.slice(1));
    const models = "#side-models .side-row";
    const projects = "#side-projects .side-row";

    await click(page, models, 0);
    assert.deepEqual(rows(models), ["false", "true", "true", "true", "true", "true"]);
    assert.equal(hash().get("models"), "1.2.3.4.5");
    assert.equal(text(page, "#count-models"), "5 of 6");

    await click(page, models, 0);
    assert.deepEqual(rows(models), Array(6).fill("true"));
    assert.equal(page.window.location.hash, "", "all rows on leaves the link");
    assert.equal(text(page, "#count-models"), "6");

    await click(page, models, 2, { altKey: true });
    assert.deepEqual(rows(models), ["false", "false", "true", "false", "false", "false"]);
    assert.equal(hash().get("models"), "2");

    await click(page, models, 2, { altKey: true });
    assert.deepEqual(rows(models), Array(6).fill("true"), "again on the only row turns everything on");

    await dblclick(page, projects, 1);
    assert.deepEqual(rows(projects), ["false", "true", "false", "false", "false", "false"]);
    assert.equal(hash().get("projects"), "1");

    await dblclick(page, projects, 1);
    assert.deepEqual(rows(projects), Array(6).fill("true"));
    assert.equal(hash().get("projects"), null);
  });
});

test("Reset turns every row back on and hides itself", async () => {
  await withPage(async (page) => {
    const reset = (name: string) => find(page, `#reset-${name}`) as HTMLButtonElement;
    assert.equal(reset("models").hidden, true);
    assert.equal(reset("projects").hidden, true);

    await click(page, "#side-models .side-row", 2, { altKey: true });
    await dblclick(page, "#side-projects .side-row", 0);
    assert.equal(reset("models").hidden, false);
    assert.equal(reset("projects").hidden, false);
    assert.equal(text(page, "#count-projects"), "1 of 6");

    await click(page, "#reset-models");
    assert.deepEqual(pressed(page, "#side-models .side-row"), Array(6).fill("true"));
    assert.equal(reset("models").hidden, true);
    assert.equal(reset("projects").hidden, false, "the other group keeps its filter");

    await click(page, "#reset-projects");
    assert.deepEqual(pressed(page, "#side-projects .side-row"), Array(6).fill("true"));
    assert.equal(page.window.location.hash, "");
  });
});

test("a link is written on a filter change, never on load or hashchange, and a mistyped one stays as typed", async () => {
  const typed = "#range=yesterday&models=x";

  await withPage(async (page) => {
    assert.equal(page.window.location.hash, typed, "loading leaves the link alone");
    assert.deepEqual(pressed(page, "#range-tabs button"), ["false", "true", "false", "false", "false"]);
    assert.deepEqual(pressed(page, "#side-models .side-row"), Array(6).fill("true"));

    await hashchange(page, "#range=7d&models=0.1");
    assert.equal(page.window.location.hash, "#range=7d&models=0.1", "a hashchange does not rewrite the link");
    assert.deepEqual(pressed(page, "#range-tabs button"), ["true", "false", "false", "false", "false"]);
    assert.deepEqual(pressed(page, "#side-models .side-row"), ["true", "true", "false", "false", "false", "false"]);

    await hashchange(page, typed);
    assert.equal(page.window.location.hash, typed);
    assert.deepEqual(pressed(page, "#range-tabs button"), ["false", "true", "false", "false", "false"]);

    await click(page, "#range-tabs button", 4);
    assert.equal(page.window.location.hash, "#range=all", "a change writes the link from the state");
  }, typed);
});

test("an empty range removes the role and label of the charts, and a range with usage puts them back", async () => {
  await withPage(async (page) => {
    for (const chart of CHARTS) {
      const host = find(page, chart);

      assert.equal(host.getAttribute("role"), null, chart);
      assert.equal(host.getAttribute("aria-label"), null, chart);
      assert.match(host.querySelector(".empty")?.textContent ?? "", /No usage in this range/, chart);
      assert.equal(host.querySelector("svg"), null, chart);
    }

    assert.match(text(page, "#tokens .empty") ?? "", /No usage in this range/);
    assert.equal(find(page, "#heat-legend").hidden, true);
    assert.equal(find(page, "#legend-daily").hidden, true);
    assert.equal(text(page, "#cap-daily"), "");

    await hashchange(page, "#range=all");

    for (const chart of CHARTS) {
      const host = find(page, chart);

      assert.equal(host.getAttribute("role"), "img", chart);
      assert.match(host.getAttribute("aria-label") ?? "", /heat map|bar chart/i, chart);
      assert.ok(host.querySelector("svg"), chart);
      assert.equal(host.querySelector(".empty"), null, chart);
    }

    assert.equal(find(page, "#heat-legend").hidden, false);
    assert.match(text(page, "#cap-daily") ?? "", /^Most expensive day /);
  }, "#range=all&models=");
});

test("Show all lists every project, Show less cuts the list back, and the choice stays through a filter change", async () => {
  await withPage(
    async (page) => {
      const listed = () => page.document.querySelectorAll("#rank-projects li.rank").length;
      const more = () => text(page, "#rank-projects .more-btn");

      assert.equal(listed(), 10);
      assert.equal(more(), "Show all 12");

      await click(page, "#rank-projects .more-btn");
      assert.equal(listed(), 12);
      assert.equal(more(), "Show less");

      await click(page, "#range-tabs button", 0);
      await click(page, "#range-tabs button", 4);
      assert.equal(listed(), 12, "the list stays open through filter changes");
      assert.equal(more(), "Show less");

      await click(page, "#rank-projects .more-btn");
      assert.equal(listed(), 10);
      assert.equal(more(), "Show all 12");
    },
    "#range=all",
    await renderWithProjects(12),
  );
});

test("the theme toggle switches the theme, saves it and relabels itself", async () => {
  await withPage(async (page) => {
    const theme = () => page.document.documentElement.dataset.theme;
    const toggle = () => find(page, "#theme-toggle");
    const sun = () => toggle().querySelectorAll("circle").length === 1;

    // Which theme the page opens in depends on the system setting, so the test goes from there.
    const start = theme();
    const other = start === "light" ? "dark" : "light";
    assert.ok(start === "light" || start === "dark");
    assert.equal(toggle().getAttribute("aria-label"), `Switch to ${other} theme`);
    assert.equal(toggle().title, `Switch to ${other} theme`);
    assert.equal(sun(), start === "dark", "the sun shows in the dark theme and the moon in the light one");

    await click(page, "#theme-toggle");
    assert.equal(theme(), other);
    assert.equal(page.window.localStorage.getItem("claude-cost-theme"), other);
    assert.equal(toggle().getAttribute("aria-label"), `Switch to ${start} theme`);
    assert.equal(toggle().title, `Switch to ${start} theme`);
    assert.equal(sun(), other === "dark");

    await click(page, "#theme-toggle");
    assert.equal(theme(), start);
    assert.equal(page.window.localStorage.getItem("claude-cost-theme"), start);
    assert.equal(page.window.location.hash, "", "the theme is not part of the link");
  });
});

test("the sidebar locks the page scroll while it is open, and Close and Escape close it", async () => {
  await withPage(async (page) => {
    const sidebar = find(page, "#sidebar");
    const scroll = () => page.document.body.style.overflow;

    assert.equal(scroll(), "");

    await click(page, "#filters-open");
    assert.equal(sidebar.hasAttribute("data-open"), true);
    assert.equal(scroll(), "hidden");

    await click(page, "#filters-close");
    assert.equal(sidebar.hasAttribute("data-open"), false);
    assert.equal(scroll(), "");

    await click(page, "#filters-open");
    await press(page, "Escape");
    assert.equal(sidebar.hasAttribute("data-open"), false);
    assert.equal(scroll(), "");
  });
});

test("a column tooltip follows the pointer, a click pins it, the arrow keys move it, and Escape unpins it", async () => {
  await withPage(async (page) => {
    const hit = "#chart-daily .hit";
    const hover = () => find(page, "#chart-daily .hover-col").getAttribute("visibility");

    assert.equal(tip(page).hidden, true);

    await point(page, "pointermove", hit, 0, 400);
    assert.equal(tip(page).hidden, false);
    assert.equal(hover(), "visible");
    const first = tipTitle(page);
    assert.match(first ?? "", /^\w{3}, \w{3} \d+$/);
    assert.match(text(page, "#tooltip .tip-total") ?? "", /^\$/);

    await point(page, "pointermove", hit, 0, 640);
    assert.notEqual(tipTitle(page), first, "the tooltip follows the pointer");

    await point(page, "pointerleave", hit);
    assert.equal(tip(page).hidden, true);
    assert.equal(hover(), "hidden");

    await click(page, hit, 0, { clientX: 300 });
    const pinned = tipTitle(page);
    assert.equal(tip(page).hasAttribute("data-pinned"), true);

    await point(page, "pointermove", hit, 0, 700);
    assert.equal(tipTitle(page), pinned, "a pinned tooltip ignores the pointer");

    await press(page, "ArrowRight");
    assert.notEqual(tipTitle(page), pinned);
    assert.equal(tip(page).hasAttribute("data-pinned"), true);

    await press(page, "ArrowLeft");
    assert.equal(tipTitle(page), pinned);

    await press(page, "Escape");
    assert.equal(tip(page).hidden, true);
    assert.equal(tip(page).hasAttribute("data-pinned"), false);
    assert.equal(hover(), "hidden");
  });
});

test("clicking the pinned column, clicking outside it or changing a filter unpins the tooltip", async () => {
  await withPage(async (page) => {
    const hit = "#chart-daily .hit";
    const unpinned = () => tip(page).hidden && !tip(page).hasAttribute("data-pinned");

    await click(page, hit, 0, { clientX: 300 });
    assert.equal(unpinned(), false);
    await click(page, hit, 0, { clientX: 300 });
    assert.equal(unpinned(), true, "the same column again");

    await click(page, hit, 0, { clientX: 300 });
    await click(page, "#feed .sec-head");
    assert.equal(unpinned(), true, "a click outside the chart");

    await click(page, "#chart-monthly .hit", 0, { clientX: 500 });
    assert.equal(unpinned(), false);
    // A link has no click that would unpin it, so this is the filter change alone.
    await hashchange(page, "#range=7d");
    assert.equal(unpinned(), true, "a filter change");
  });
});

test("the heat maps show a tooltip over a cell and hide it when the pointer leaves", async () => {
  await withPage(async (page) => {
    await point(page, "pointermove", "#heat-days rect[data-i]", 20, 200);
    assert.equal(tip(page).hidden, false);
    assert.match(tipTitle(page) ?? "", /^\w{3}, \w{3} \d+$/);

    await point(page, "pointerleave", "#heat-days svg");
    assert.equal(tip(page).hidden, true);

    await point(page, "pointermove", "#heat-hours rect[data-i]", 30, 260);
    assert.equal(tip(page).hidden, false);
    assert.match(tipTitle(page) ?? "", /^\w{3} \d\d:00$/);

    await point(page, "pointermove", "#heat-hours svg", 0, 0);
    assert.equal(tip(page).hidden, true, "the gap between cells hides it");

    await click(page, "#chart-daily .hit", 0, { clientX: 300 });
    const pinned = tipTitle(page);
    await point(page, "pointermove", "#heat-hours svg", 0, 0);

    assert.equal(tip(page).hidden, false, "a gap leaves a pinned column tooltip shown");
    assert.equal(tipTitle(page), pinned);
  });
});

test("resizing the window draws the charts again at the new width and unpins the tooltip", async () => {
  await withPage(async (page) => {
    const widths = () =>
      ["#chart-daily", "#chart-monthly", "#chart-agents"].map((chart) =>
        page.document.querySelector(`${chart} svg`)?.getAttribute("width"),
      );

    assert.deepEqual(widths(), ["900", "900", "900"]);

    await click(page, "#chart-daily .hit", 0, { clientX: 300 });
    assert.equal(tip(page).hasAttribute("data-pinned"), true);

    await page.resize(600);
    assert.deepEqual(widths(), ["600", "600", "600"]);
    assert.equal(tip(page).hidden, true);
    assert.equal(tip(page).hasAttribute("data-pinned"), false);
    assert.ok(page.document.querySelector("#chart-daily svg"), "the host is never left empty");

    await page.resize(1100);
    assert.deepEqual(widths(), ["1100", "1100", "1100"]);
  }, "#range=all");
});

test("the profile tabs show only when the data has more than one profile", async () => {
  await withPage(async (page) => {
    assert.equal(find(page, "#profile-tabs").hidden, false);
    assert.equal(find(page, "#profile-sep").hidden, false);
  });

  await withPage(
    async (page) => {
      assert.equal(find(page, "#profile-tabs").hidden, true);
      assert.equal(find(page, "#profile-sep").hidden, true);
      assert.equal(page.document.querySelectorAll("#profile-tabs button").length, 0);
    },
    "",
    await renderWithOneProfile(),
  );
});

test("a profile hides the rows it has no usage for, and the count leaves them out", async () => {
  await withPage(async (page) => {
    const projects = "#side-projects .side-row";
    const hidden = () => [...page.document.querySelectorAll<HTMLElement>(projects)].map((row) => row.hidden);

    assert.deepEqual(hidden(), Array(6).fill(false));
    assert.equal(text(page, "#count-projects"), "6");

    // The vertex profile has usage in the first and last project only.
    await click(page, "#profile-tabs button", 1);
    assert.deepEqual(hidden(), [false, true, true, true, true, false]);
    assert.equal(text(page, "#count-projects"), "2");

    await click(page, projects, 5);
    assert.equal(text(page, "#count-projects"), "1 of 2");
    assert.equal(find(page, "#reset-projects").hidden, false);

    await click(page, "#profile-tabs button", 0);
    assert.deepEqual(hidden(), Array(6).fill(false));
    assert.equal(text(page, "#count-projects"), "5 of 6", "the filter stays when the profile changes");
  });
});

test("a column chart finds the column and places the tooltip from where its svg sits on the page", async () => {
  await withPage(async (page) => {
    const hit = "#chart-daily .hit";
    const svg = find(page, "#chart-daily svg");
    const shiftX = () => Number(/translate\((-?[\d.]+)px/.exec(tip(page).style.transform)?.[1]);
    const at = (left: number) => {
      svg.getBoundingClientRect = () =>
        ({ left, right: left + 900, top: 0, bottom: 260, width: 900, height: 260, x: left, y: 0 }) as ReturnType<
          typeof svg.getBoundingClientRect
        >;
    };

    at(0);
    await point(page, "pointermove", hit, 0, 400);
    const title = tipTitle(page);
    const x = shiftX();

    // Moved 50 px right, the same pointer position is an earlier column, and the old column is 50 px further on.
    at(50);
    await point(page, "pointermove", hit, 0, 400);
    assert.notEqual(tipTitle(page), title);

    await point(page, "pointermove", hit, 0, 450);
    assert.equal(tipTitle(page), title);
    assert.equal(shiftX(), x + 50, "the tooltip moves with the column");
  });
});
