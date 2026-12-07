import { type KpiCell, kpiCells } from "../model/kpis.ts";
import { dash } from "../state.ts";

function Kpi({ cell }: { cell: KpiCell }) {
  return (
    <div class={`kpi${cell.big ? " kpi-big" : ""}`}>
      <div class="kpi-label">{cell.label}</div>

      <div class={`kpi-value${cell.dim ? " dim" : ""}`}>
        {cell.arrow ? <span class="arrow">{cell.arrow}</span> : null}
        {cell.value}
      </div>

      <div class="kpi-sub">{cell.sub}</div>
    </div>
  );
}

export function Kpis() {
  return (
    <section class="sec sec-kpis" aria-label="Summary">
      <div class="kpis" id="kpis">
        {kpiCells(dash.value).map((cell) => (
          <Kpi key={cell.label} cell={cell} />
        ))}
      </div>
    </section>
  );
}
