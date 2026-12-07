import { useState } from "preact/hooks";

import { arraySum, byModel, byProject, groupSum, matcher, sumOf } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { pct, plural, usd } from "../model/format.ts";
import { dash } from "../state.ts";

const RANK_LIMIT = 10;
// Rows that would print as $0.00 are left out of the rankings.
const MIN_RANKED = 0.005;

interface RankItem {
  key: number;
  label: string;
  title?: string;
  sub?: string;
  value: number;
  color: string;
}

function Ranking({
  items,
  total,
  more,
}: {
  items: RankItem[];
  total: number;
  more?: { limit: number; expanded: boolean; toggle: () => void };
}) {
  const top = items.length ? items[0].value : 0;
  const shownItems = more && !more.expanded ? items.slice(0, more.limit) : items;

  return (
    <>
      {shownItems.map((it) => (
        <li class="rank" key={it.key}>
          <div class="rank-line">
            <span class="rank-name" title={it.title}>
              {it.label}
              {it.sub ? <span class="sub">{it.sub}</span> : null}
            </span>
            <span class="rank-cost">{usd(it.value)}</span>
            <span class="rank-share">{pct(it.value, total)}</span>
          </div>

          <div class="rank-bar">
            <i style={{ width: `${top > 0 ? (it.value / top) * 100 : 0}%`, background: it.color }} />
          </div>
        </li>
      ))}

      {more && items.length > more.limit ? (
        <li>
          <button class="more-btn" type="button" onClick={more.toggle}>
            {more.expanded ? "Show less" : `Show all ${items.length}`}
          </button>
        </li>
      ) : null}

      {!shownItems.length ? <li class="rank-empty">Nothing to rank in this range.</li> : null}
    </>
  );
}

// Show all keeps its state across filter changes, so it lives with the projects list.
function ProjectRanking({ items, total }: { items: RankItem[]; total: number }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Ranking items={items} total={total} more={{ limit: RANK_LIMIT, expanded, toggle: () => setExpanded(!expanded) }} />
  );
}

// The two lists and their captions.
function rankings(dash: Dashboard) {
  const { data, state, view } = dash;
  const pass = matcher(dash);
  const total = sumOf(dash, pass);

  // Models
  const perModel = groupSum(dash, pass, byModel(dash), dash.n.models);
  const models = dash.modelInfo
    .map((m, i) => ({
      key: i,
      label: m.name,
      value: perModel[i],
      color: dash.modelColors[i],
    }))
    .filter((m) => m.value >= MIN_RANKED)
    .sort((a, b) => b.value - a.value);
  const modelsCaption = models.length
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
      key: i,
      label: p.label,
      title: p.path ?? p.folder,
      value: perProject[i],
      color: "var(--accent)",
      sub: allModels ? plural(sessions[i], "session") : "",
    }))
    .filter((p) => p.value >= MIN_RANKED)
    .sort((a, b) => b.value - a.value);

  const topN = Math.min(3, projects.length);
  const topShare = Math.round((arraySum(projects.slice(0, topN).map((p) => p.value)) / total) * 100);

  const projectsCaption = !projects.length
    ? ""
    : topN === 1
      ? `${projects[0].label} is ${topShare}% of spend`
      : `Top ${topN} projects are ${topShare}%`;

  return { total, models, modelsCaption, projects, projectsCaption };
}

export function Rankings() {
  const { total, models, modelsCaption, projects, projectsCaption } = rankings(dash.value);

  return (
    <section class="sec" aria-label="Models and projects">
      <div class="two-col">
        <div>
          <div class="sec-head">
            <h2>Models</h2>

            <span class="caption" id="cap-models">
              {modelsCaption}
            </span>
          </div>

          <ol class="ranking" id="rank-models">
            <Ranking items={models} total={total} />
          </ol>
        </div>

        <div>
          <div class="sec-head">
            <h2>Projects</h2>

            <span class="caption" id="cap-projects">
              {projectsCaption}
            </span>
          </div>

          <ol class="ranking" id="rank-projects">
            <ProjectRanking items={projects} total={total} />
          </ol>
        </div>
      </div>
    </section>
  );
}
