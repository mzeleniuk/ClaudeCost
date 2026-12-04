import { arraySum, byModel, byProject, groupSum, matcher, sumOf } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { pct, plural, usd } from "../model/format.ts";
import { byId, fill, h } from "./dom.ts";

let showAllProjects = false;
const RANK_LIMIT = 10;
// Rows that would print as $0.00 are left out of the rankings.
const MIN_RANKED = 0.005;

function renderRanking(
  host: HTMLElement,
  items: { label: string; title?: string; sub?: string; value: number; color: string }[],
  total: number,
  more?: { limit: number; expanded: boolean; toggle: () => void },
) {
  const top = items.length ? items[0].value : 0;
  const shownItems = more && !more.expanded ? items.slice(0, more.limit) : items;
  const rows = shownItems.map((it) => {
    const bar = h("i");
    bar.style.width = `${top > 0 ? (it.value / top) * 100 : 0}%`;
    bar.style.background = it.color;

    return h("li", { class: "rank" }, [
      h("div", { class: "rank-line" }, [
        h("span", { class: "rank-name", title: it.title }, [
          document.createTextNode(it.label),
          it.sub ? h("span", { class: "sub", text: it.sub }) : null,
        ]),
        h("span", { class: "rank-cost", text: usd(it.value) }),
        h("span", { class: "rank-share", text: pct(it.value, total) }),
      ]),
      h("div", { class: "rank-bar" }, [bar]),
    ]);
  });

  if (more && items.length > more.limit) {
    const btn = h("button", {
      class: "more-btn",
      text: more.expanded ? "Show less" : `Show all ${items.length}`,
      attrs: { type: "button" },
    });

    btn.addEventListener("click", more.toggle);
    rows.push(h("li", {}, [btn]));
  }

  if (!rows.length) rows.push(h("li", { class: "rank-empty", text: "Nothing to rank in this range." }));
  fill(host, rows);
}

export function renderRankings(dash: Dashboard) {
  const { data, state, view } = dash;
  const pass = matcher(dash);
  const total = sumOf(dash, pass);

  // Models
  const perModel = groupSum(dash, pass, byModel(dash), dash.n.models);
  const models = dash.modelInfo
    .map((m, i) => ({
      label: m.name,
      value: perModel[i],
      color: dash.modelColors[i],
    }))
    .filter((m) => m.value >= MIN_RANKED)
    .sort((a, b) => b.value - a.value);
  renderRanking(byId("rank-models"), models, total);
  byId("cap-models").textContent = models.length
    ? `${models[0].label} is ${Math.round((models[0].value / total) * 100)}% of spend`
    : "";

  // Projects, with the sessions that overlap the range. Sessions have no model
  // column, so the count would be wrong while a model filter is on.
  const allModels = state.modelOn.every(Boolean);
  const perProject = groupSum(dash, pass, byProject(dash), dash.n.projects);
  const sessions = new Int32Array(dash.n.projects);
  const S = data.sessions;

  for (let k = 0; k < S.project.length; k++) {
    if (state.profile >= 0 && S.profile[k] !== state.profile) continue;
    if (!state.projectOn[S.project[k]]) continue;
    if (S.lastDay[k] >= view.lo && S.firstDay[k] <= view.hi) sessions[S.project[k]]++;
  }

  const projects = data.projects
    .map((p, i) => ({
      label: p.label,
      title: p.path ?? p.folder,
      value: perProject[i],
      color: "var(--accent)",
      sub: allModels ? plural(sessions[i], "session") : "",
    }))
    .filter((p) => p.value >= MIN_RANKED)
    .sort((a, b) => b.value - a.value);

  renderRanking(byId("rank-projects"), projects, total, {
    limit: RANK_LIMIT,
    expanded: showAllProjects,
    toggle: () => {
      showAllProjects = !showAllProjects;
      renderRankings(dash);
    },
  });

  const topN = Math.min(3, projects.length);
  const topShare = Math.round((arraySum(projects.slice(0, topN).map((p) => p.value)) / total) * 100);

  byId("cap-projects").textContent = !projects.length
    ? ""
    : topN === 1
      ? `${projects[0].label} is ${topShare}% of spend`
      : `Top ${topN} projects are ${topShare}%`;
}
