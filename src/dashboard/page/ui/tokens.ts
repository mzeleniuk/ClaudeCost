import { arraySum, categoryCost, matcher, sumOf } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { compact, pct, usd } from "../model/format.ts";
import { byId, dot, fill, h } from "./dom.ts";

const TOKEN_KINDS = [
  { name: "Input", color: "var(--tok-input)" },
  { name: "Output", color: "var(--tok-output)" },
  { name: "Cache write", color: "var(--tok-write)" },
  { name: "Cache read", color: "var(--tok-read)" },
];

// One 100% stacked bar with a legend underneath.
function splitBlock(label: string, values: number[], format: (v: number) => string) {
  const total = arraySum(values);
  const bar = h("div", { class: "split-bar", attrs: { role: "img" } });
  const summary = TOKEN_KINDS.map((k, i) => `${k.name} ${pct(values[i], total)}`).join(", ");

  bar.setAttribute("aria-label", `${label}: ${summary}`);

  for (let i = 0; i < values.length; i++) {
    if (values[i] <= 0) continue;

    const seg = h("i");
    seg.style.flexGrow = String(values[i] / total);
    seg.style.background = TOKEN_KINDS[i].color;
    bar.append(seg);
  }

  const legend = h(
    "div",
    { class: "split-legend" },
    TOKEN_KINDS.map((k, i) => {
      const swatch = dot(k.color);
      return h("span", {}, [
        swatch,
        document.createTextNode(`${k.name} `),
        h("b", { text: pct(values[i], total) }),
        document.createTextNode(` ${format(values[i])}`),
      ]);
    }),
  );

  return h("div", { class: "split" }, [h("div", { class: "split-label", text: label }), bar, legend]);
}

export function renderTokens(dash: Dashboard) {
  const { F } = dash;
  const pass = matcher(dash);
  const tokens = [F.input, F.output, F.cacheWrite, F.cacheRead].map((arr) => sumOf(dash, pass, (i) => arr[i]));
  const costs = categoryCost(dash).map((arr) => sumOf(dash, pass, (i) => arr[i]));
  const totalTokens = arraySum(tokens);
  const totalCost = arraySum(costs);
  const host = byId("tokens");

  if (!(totalTokens > 0)) {
    byId("cap-tokens").textContent = "";
    fill(host, [
      h("div", {
        class: "empty",
        text: "No usage in this range.",
        attrs: { style: "height:120px" },
      }),
    ]);
    return;
  }

  byId("cap-tokens").textContent = `${compact(totalTokens)} tokens, ${usd(sumOf(dash, pass))}`;

  const uncached = sumOf(dash, pass, (i) => F.uncachedCost[i]);
  const spent = sumOf(dash, pass);
  const readTokens = pct(tokens[3], totalTokens).replace("<", "under ");
  const readCost = pct(costs[3], totalCost).replace("<", "under ");

  let sentence = `Cache reads are ${readTokens} of tokens and ${readCost} of cost.`;
  if (uncached > spent) sentence += ` Without caching this range would have cost ${usd(uncached)}.`;

  fill(host, [
    splitBlock("Tokens", tokens, compact),
    splitBlock("Cost", costs, usd),
    h("p", { class: "sentence", text: sentence }),
  ]);
}
