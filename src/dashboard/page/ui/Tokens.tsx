import { arraySum, categoryCost, matcher, sumOf } from "../model/aggregate.ts";
import type { Dashboard } from "../model/dashboard.ts";
import { compact, pct, usd } from "../model/format.ts";
import { dash } from "../state.ts";
import { Empty } from "./Empty.tsx";

const TOKEN_KINDS = [
  { name: "Input", color: "var(--tok-input)" },
  { name: "Output", color: "var(--tok-output)" },
  { name: "Cache write", color: "var(--tok-write)" },
  { name: "Cache read", color: "var(--tok-read)" },
];

// One 100% stacked bar with a legend underneath.
function SplitBlock({ label, values, format }: { label: string; values: number[]; format: (v: number) => string }) {
  const total = arraySum(values);
  const summary = TOKEN_KINDS.map((k, i) => `${k.name} ${pct(values[i], total)}`).join(", ");

  return (
    <div class="split">
      <div class="split-label">{label}</div>

      <div class="split-bar" role="img" aria-label={`${label}: ${summary}`}>
        {values.map((v, i) =>
          v > 0 ? (
            <i key={TOKEN_KINDS[i].name} style={{ flexGrow: String(v / total), background: TOKEN_KINDS[i].color }} />
          ) : null,
        )}
      </div>

      <div class="split-legend">
        {TOKEN_KINDS.map((k, i) => (
          <span key={k.name}>
            <i class="dot" style={{ background: k.color }} />
            {`${k.name} `}
            <b>{pct(values[i], total)}</b>
            {` ${format(values[i])}`}
          </span>
        ))}
      </div>
    </div>
  );
}

// The token and cost totals per kind, and the sentence under them. They are null when the range is empty.
function tokenSplit(dash: Dashboard) {
  const { F } = dash;
  const pass = matcher(dash);
  const tokens = [F.input, F.output, F.cacheWrite, F.cacheRead].map((arr) => sumOf(dash, pass, (i) => arr[i]));
  const costs = categoryCost(dash).map((arr) => sumOf(dash, pass, (i) => arr[i]));
  const totalTokens = arraySum(tokens);
  const totalCost = arraySum(costs);

  if (!(totalTokens > 0)) return null;

  const uncached = sumOf(dash, pass, (i) => F.uncachedCost[i]);
  const spent = sumOf(dash, pass);
  const readTokens = pct(tokens[3], totalTokens).replace("<", "under ");
  const readCost = pct(costs[3], totalCost).replace("<", "under ");

  let sentence = `Cache reads are ${readTokens} of tokens and ${readCost} of cost.`;
  if (uncached > spent) sentence += ` Without caching this range would have cost ${usd(uncached)}.`;

  return { tokens, costs, caption: `${compact(totalTokens)} tokens, ${usd(spent)}`, sentence };
}

export function Tokens() {
  const split = tokenSplit(dash.value);

  return (
    <section class="sec" aria-labelledby="h-tokens">
      <div class="sec-head">
        <h2 id="h-tokens">Tokens versus dollars</h2>

        <span class="caption" id="cap-tokens">
          {split?.caption ?? ""}
        </span>
      </div>

      <div id="tokens">
        {split ? (
          <>
            <SplitBlock label="Tokens" values={split.tokens} format={compact} />
            <SplitBlock label="Cost" values={split.costs} format={usd} />
            <p class="sentence">{split.sentence}</p>
          </>
        ) : (
          <Empty height={120} text="No usage in this range." />
        )}
      </div>
    </section>
  );
}
