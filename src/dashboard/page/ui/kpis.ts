import type { Dashboard } from "../model/dashboard.ts";
import { type KpiCell, kpiCells } from "../model/kpis.ts";
import { byId, fill, h } from "./dom.ts";

function kpi(cell: KpiCell) {
  const valueEl = h("div", { class: `kpi-value${cell.dim ? " dim" : ""}` });

  if (cell.arrow) fill(valueEl, [h("span", { class: "arrow", text: cell.arrow }), document.createTextNode(cell.value)]);
  else valueEl.textContent = cell.value;

  return h("div", { class: `kpi${cell.big ? " kpi-big" : ""}` }, [
    h("div", { class: "kpi-label", text: cell.label }),
    valueEl,
    h("div", { class: "kpi-sub", text: cell.sub }),
  ]);
}

export function renderKpis(dash: Dashboard) {
  fill(byId("kpis"), kpiCells(dash).map(kpi));
}
