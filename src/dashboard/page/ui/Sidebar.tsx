import { byModel, byProject, groupSum, matcher } from "../model/aggregate.ts";
import type { Dashboard, Filters } from "../model/dashboard.ts";
import { allOn, showOnly, toggleRow } from "../model/filters.ts";
import { usd } from "../model/format.ts";
import { change, dash, sidebarOpen } from "../state.ts";

interface Rows {
  on: readonly boolean[];
  items: { label: string; color?: string; title?: string }[];
  costs: ArrayLike<number>;
  seen: ArrayLike<number>;
}

// The filter that a group of rows sets.
type Field = "modelOn" | "projectOn";

function SideRows({ field, on, items, costs, seen }: Rows & { field: Field }) {
  return items.map((item, i) => (
    <button
      key={i}
      class="side-row"
      title={item.title}
      type="button"
      hidden={seen[i] === 0}
      aria-pressed={on[i]}
      onClick={(e) => change((f) => ({ ...f, [field]: e.altKey ? showOnly(f[field], i) : toggleRow(f[field], i) }))}
      onDblClick={() => change((f) => ({ ...f, [field]: showOnly(f[field], i) }))}
    >
      {item.color ? <i class="dot" style={{ background: item.color }} /> : null}
      <span class="name">{item.label}</span>
      <span class="amt">{usd(costs[i])}</span>
    </button>
  ));
}

function SideGroup({ name, title, field, rows }: { name: string; title: string; field: Field; rows: Rows }) {
  let shown = 0;
  let active = 0;

  rows.items.forEach((_, i) => {
    if (rows.seen[i] === 0) return;

    shown += 1;
    if (rows.on[i]) active += 1;
  });

  return (
    <div class="group">
      <div class="group-head">
        <span>{title}</span>

        <span class="group-meta">
          <button
            class="text-btn reset"
            id={`reset-${name}`}
            type="button"
            hidden={active === shown}
            onClick={() => change((f): Filters => ({ ...f, [field]: allOn(f[field].length) }))}
          >
            Reset
          </button>

          <span id={`count-${name}`}>{active === shown ? String(shown) : `${active} of ${shown}`}</span>
        </span>
      </div>

      <div id={`side-${name}`}>
        <SideRows field={field} {...rows} />
      </div>
    </div>
  );
}

// The rows of both groups, with what each costs under the other filters and whether the profile has it.
function sideRows(dash: Dashboard) {
  const { state, n } = dash;
  const inProfile = matcher(dash, { range: false, models: false, projects: false });
  const one = () => 1;

  return {
    models: {
      on: state.modelOn,
      items: dash.modelInfo.map((m, i) => ({ label: m.name, color: dash.modelColors[i] })),
      costs: groupSum(dash, matcher(dash, { models: false }), byModel(dash), n.models),
      seen: groupSum(dash, inProfile, byModel(dash), n.models, one),
    },
    projects: {
      on: state.projectOn,
      items: dash.data.projects.map((p) => ({ label: p.label, title: p.path ?? p.folder })),
      costs: groupSum(dash, matcher(dash, { projects: false }), byProject(dash), n.projects),
      seen: groupSum(dash, inProfile, byProject(dash), n.projects, one),
    },
  };
}

export function Sidebar() {
  const { models, projects } = sideRows(dash.value);

  return (
    <aside class="side" id="sidebar" aria-label="Filters" data-open={sidebarOpen.value ? "" : undefined}>
      <div class="side-top">
        <span>Filters</span>

        <button
          class="text-btn"
          id="filters-close"
          type="button"
          onClick={() => {
            sidebarOpen.value = false;
          }}
        >
          Close
        </button>
      </div>

      <SideGroup name="models" title="Models" field="modelOn" rows={models} />
      <SideGroup name="projects" title="Projects" field="projectOn" rows={projects} />
    </aside>
  );
}
