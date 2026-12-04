import { byModel, byProject, groupSum, matcher } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { usd } from "../model/format.ts";
import { byId, dot, fill, h } from "./dom.ts";

const sidebar = byId("sidebar");

export function setSidebar(open: boolean) {
  sidebar.toggleAttribute("data-open", open);
  document.body.style.overflow = open ? "hidden" : "";
}

let modelRows: HTMLButtonElement[] = [];
let projectRows: HTMLButtonElement[] = [];

/**
 * Click toggles a row, alt-click or double-click shows only that row.
 * Doing it again on the only active row turns everything back on.
 */
function showOnly(on: boolean[], i: number) {
  const alreadyOnly = on.every((v, k) => v === (k === i));

  on.forEach((_, k) => {
    on[k] = alreadyOnly || k === i;
  });
}

function buildRows(
  host: HTMLElement,
  on: boolean[],
  items: { label: string; color?: string; title?: string }[],
  onChange: (fn: () => void) => void,
) {
  const rows = items.map((item, i) => {
    const b = h("button", { class: "side-row", title: item.title, attrs: { type: "button" } }, [
      item.color ? dot(item.color) : null,
      h("span", { class: "name", text: item.label }),
      h("span", { class: "amt" }),
    ]) as HTMLButtonElement;

    b.addEventListener("click", (e) =>
      onChange(() => {
        if (e.altKey) showOnly(on, i);
        else on[i] = !on[i];
      }),
    );

    b.addEventListener("dblclick", () => onChange(() => showOnly(on, i)));
    return b;
  });

  fill(host, rows);
  return rows;
}

export function setupSidebar(dash: Dashboard, onChange: (fn: () => void) => void) {
  byId("filters-open").addEventListener("click", () => setSidebar(true));
  byId("filters-close").addEventListener("click", () => setSidebar(false));

  modelRows = buildRows(
    byId("side-models"),
    dash.state.modelOn,
    dash.modelInfo.map((m, i) => ({ label: m.name, color: dash.modelColors[i] })),
    onChange,
  );

  projectRows = buildRows(
    byId("side-projects"),
    dash.state.projectOn,
    dash.data.projects.map((p) => ({
      label: p.label,
      title: p.path ?? p.folder,
    })),
    onChange,
  );

  for (const [id, on] of [
    ["models", dash.state.modelOn],
    ["projects", dash.state.projectOn],
  ] as [string, boolean[]][]) {
    byId(`reset-${id}`).addEventListener("click", () => onChange(() => on.fill(true)));
  }
}

function updateRows(
  rows: HTMLElement[],
  on: boolean[],
  costs: Float64Array<ArrayBufferLike>,
  seen: Float64Array<ArrayBufferLike>,
  countId: string,
  resetId: string,
) {
  let shown = 0;
  let active = 0;

  rows.forEach((row, i) => {
    row.hidden = seen[i] === 0;
    row.setAttribute("aria-pressed", String(on[i]));
    const amt = row.querySelector(".amt");
    if (amt) amt.textContent = usd(costs[i]);

    if (!row.hidden) {
      shown += 1;
      if (on[i]) active += 1;
    }
  });

  byId(countId).textContent = active === shown ? String(shown) : `${active} of ${shown}`;
  byId(resetId).hidden = active === shown;
}

export function updateSidebar(dash: Dashboard) {
  const { state, n } = dash;
  const inProfile = matcher(dash, { range: false, models: false, projects: false });
  const one = () => 1;

  updateRows(
    modelRows,
    state.modelOn,
    groupSum(dash, matcher(dash, { models: false }), byModel(dash), n.models),
    groupSum(dash, inProfile, byModel(dash), n.models, one),
    "count-models",
    "reset-models",
  );

  updateRows(
    projectRows,
    state.projectOn,
    groupSum(dash, matcher(dash, { projects: false }), byProject(dash), n.projects),
    groupSum(dash, inProfile, byProject(dash), n.projects, one),
    "count-projects",
    "reset-projects",
  );
}
