import type { Dashboard } from "./dashboard.ts";

interface Use {
  range?: boolean;
  models?: boolean;
  projects?: boolean;
}

// A predicate over fact rows for the current profile, range and filters.
export function matcher(
  dash: Dashboard,
  { range = true, models = true, projects = true }: Use = {},
): (i: number) => boolean {
  const { F, view } = dash;
  const { lo, hi } = view;
  const { profile, modelOn, projectOn } = dash.state;

  return (i) =>
    (profile < 0 || F.profile[i] === profile) &&
    (!range || (F.day[i] >= lo && F.day[i] <= hi)) &&
    (!models || modelOn[F.model[i]]) &&
    (!projects || projectOn[F.project[i]]);
}

const costOf = (dash: Dashboard) => (i: number) => dash.F.cost[i];

// Sum `value(i)` into a rows x cols table, for every fact row that passes.
export function tabulate(
  dash: Dashboard,
  pass: (i: number) => boolean,
  rows: number,
  cols: number,
  row: (i: number) => number,
  col: (i: number) => number,
  value: (i: number) => number = costOf(dash),
) {
  const out = new Float64Array(rows * cols);

  for (let i = 0; i < dash.n.rows; i++) {
    if (pass(i)) out[row(i) * cols + col(i)] += value(i);
  }

  return out;
}

// Sum `value(i)` per key.
export function groupSum(
  dash: Dashboard,
  pass: (i: number) => boolean,
  key: (i: number) => number,
  size: number,
  value: (i: number) => number = costOf(dash),
) {
  return tabulate(dash, pass, size, 1, key, () => 0, value);
}

export function sumOf(dash: Dashboard, pass: (i: number) => boolean, value: (i: number) => number = costOf(dash)) {
  let total = 0;
  for (let i = 0; i < dash.n.rows; i++) if (pass(i)) total += value(i);

  return total;
}

export function arraySum(values: ArrayLike<number>) {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i];

  return total;
}

export const byDay = (dash: Dashboard) => (i: number) => dash.F.day[i];
export const byModel = (dash: Dashboard) => (i: number) => dash.F.model[i];
export const byProject = (dash: Dashboard) => (i: number) => dash.F.project[i];
export const messagesOf = (dash: Dashboard) => (i: number) => dash.F.messages[i];

// Cost by token kind, in the order input, output, cache write, cache read.
export const categoryCost = (dash: Dashboard) => {
  const { F } = dash;
  return [F.costInput, F.costOutput, F.costCacheWrite, F.costCacheRead];
};
