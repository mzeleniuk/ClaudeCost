import type { DashboardData } from "../../types.ts";
import { createDashboard } from "./model/dashboard.ts";
import { readHash } from "./model/hash.ts";
import { computeView } from "./model/range.ts";
import { renderAgents } from "./ui/agents.ts";
import { renderDaily } from "./ui/daily.ts";
import { byId } from "./ui/dom.ts";
import { renderFooter } from "./ui/footer.ts";
import { setupTabs, syncTabs, syncTheme, writeHash } from "./ui/header.ts";
import { buildHeatLegend, renderHeat } from "./ui/heat.ts";
import { renderKpis } from "./ui/kpis.ts";
import { renderMonthly } from "./ui/monthly.ts";
import { renderRankings } from "./ui/rankings.ts";
import { setSidebar, setupSidebar, updateSidebar } from "./ui/sidebar.ts";
import { renderTokens } from "./ui/tokens.ts";
import { onTipKey, resetTip } from "./ui/tooltip.ts";

// The page reads and changes everything through dash.
const dash = createDashboard(JSON.parse(byId("claude-cost-data").textContent ?? "{}") as DashboardData);

function change(fn: () => void) {
  fn();
  writeHash(dash);
  render();
}

function render() {
  resetTip();
  computeView(dash);
  syncTabs(dash);
  updateSidebar(dash);
  renderKpis(dash);
  renderDaily(dash);
  renderMonthly(dash);
  renderRankings(dash);
  renderHeat(dash);
  renderTokens(dash);
  renderAgents(dash);
}

// Escape closes both the tooltip and the sidebar.
document.addEventListener("keydown", (e) => {
  onTipKey(e);
  if (e.key === "Escape") setSidebar(false);
});

setupTabs(dash, change);
setupSidebar(dash, change);
readHash(dash, location.hash);
syncTheme();
buildHeatLegend();
renderFooter(dash);
render();
addEventListener("hashchange", () => {
  readHash(dash, location.hash);
  render();
});
