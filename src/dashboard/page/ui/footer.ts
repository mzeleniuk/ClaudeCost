import type { Dashboard } from "../model/dashboard.ts";
import { footerLines } from "../model/footer.ts";
import { byId, fill, h } from "./dom.ts";

export function renderFooter(dash: Dashboard) {
  fill(
    byId("foot"),
    footerLines(dash).map((text) => h("p", { text })),
  );
}
