import type { DashboardData, DashboardFacts } from "../../../types.ts";
import { buildCalendar, type Calendar } from "./calendar.ts";
import { localClock, type Clock } from "./dates.ts";
import { allOn } from "./filters.ts";
import { compareVersionsDesc, FAMILIES, parseModel } from "./models.ts";
import { pickDefaultRange, rangeBounds, type RangeId } from "./range.ts";

export interface ModelInfo {
  family: string | null;
  version: number[];
  name: string;
  id: string;
}

// What the filters select. Every change makes a new object with new arrays.
export interface Filters {
  range: RangeId;
  // Profile index, or -1 for all profiles.
  profile: number;
  modelOn: readonly boolean[];
  projectOn: readonly boolean[];
}

// Everything the page reads, so that each function takes it as an argument.
export interface Dashboard {
  // The models reordered and the facts remapped to match.
  data: DashboardData;
  F: DashboardFacts;
  n: { rows: number; days: number; models: number; projects: number; profiles: number };
  cal: Calendar;
  generated: Clock;
  capturedFrom: Clock | null;
  modelInfo: ModelInfo[];
  modelColors: string[];
  defaultRange: RangeId;
  // Both change only through withFilters, which makes a new dashboard.
  readonly state: Filters;
  // Inclusive day-index bounds of the selected range. Empty when hi < lo.
  readonly view: Readonly<{ lo: number; hi: number }>;
}

export function createDashboard(input: DashboardData): Dashboard {
  // Models arrive by cost. Stacks and legends use a fixed order instead, family
  // first and the newest version first within it. The palette was validated
  // for neighbors in this order, and a model keeps its place as costs change.
  const order = input.models
    .map((id, i) => ({ i, ...parseModel(id) }))
    .sort((a, b) => {
      const rank = (f: string | null) => (f ? FAMILIES.indexOf(f) : FAMILIES.length);
      return rank(a.family) - rank(b.family) || compareVersionsDesc(a.version, b.version) || a.i - b.i;
    });

  const newIndex = new Array<number>(order.length);

  order.forEach((m, k) => {
    newIndex[m.i] = k;
  });

  const data: DashboardData = {
    ...input,
    facts: { ...input.facts, model: input.facts.model.map((model) => newIndex[model]) },
    models: order.map((m) => input.models[m.i]),
  };

  const F = data.facts;
  const modelInfo = data.models.map((id) => ({ ...parseModel(id), id }));

  // Ids that parse to the same name, such as "claude-sonnet-4-5" and
  // "claude-sonnet-4-5@20250929", show their full id so they stay apart.
  {
    const seen = new Map<string, number>();

    for (const m of modelInfo) seen.set(m.name, (seen.get(m.name) ?? 0) + 1);
    for (const m of modelInfo) if ((seen.get(m.name) ?? 0) > 1) m.name = m.id;
  }

  // The newest model in a family gets step 1, then 2, then 3 for everything
  // older. The list is already sorted newest first, so the position within the
  // family is the rank, and two ids with one version still get different steps.
  const modelColors = modelInfo.map((info, i) => {
    if (!info.family) return "var(--fg-3)";

    const rank = modelInfo.slice(0, i).filter((m) => m.family === info.family).length;
    return `var(--${info.family}-${Math.min(rank, 2) + 1})`;
  });

  const n = {
    rows: F.day.length,
    days: data.days.length,
    models: data.models.length,
    projects: data.projects.length,
    profiles: data.profiles.length,
  };

  const dash: Dashboard = {
    data,
    F,
    n,
    cal: buildCalendar(data.days),
    generated: localClock(data.generatedAt, data.timezone),
    capturedFrom: data.since ? localClock(data.since, data.timezone) : null,
    modelInfo,
    modelColors,
    defaultRange: "all",
    state: {
      // parseHash sets the range the page opens on.
      range: "all",
      profile: -1,
      modelOn: allOn(n.models),
      projectOn: allOn(n.projects),
    },
    view: { lo: 0, hi: -1 },
  };

  dash.defaultRange = pickDefaultRange(dash);
  return dash;
}

// The dashboard for other filters, with the view they select. The base is built once and never changes.
export function withFilters(base: Dashboard, filters: Filters): Dashboard {
  return { ...base, state: filters, view: rangeBounds(base, filters.range) };
}
