import type { Dashboard } from "./dashboard.ts";
import { fmtMDY } from "./dates.ts";
import { count, plural, usd } from "./format.ts";

// Where each provider's real bill is. The page cannot import src/providers.ts, so a test keeps the two in step.
export const BILLING_SOURCES: Record<string, string> = {
  vertex: "GCP Billing export",
  anthropic: "Claude Console usage page",
  bedrock: "AWS Cost Explorer",
};

// "A", "A and B", "A, B and C".
export function joinNames(names: string[]) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// The paragraphs of the page footer.
export function footerLines(dash: Dashboard) {
  const { data, generated } = dash;
  const unique = (list: string[]) => [...new Set(list.filter(Boolean))];
  const regions = unique(data.profiles.map((p) => p.region));
  const files = unique(data.profiles.map((p) => p.pricingFile));
  const providers = unique(data.profiles.map((p) => p.provider));
  const bills = Object.keys(BILLING_SOURCES)
    .filter((provider) => providers.includes(provider))
    .map((provider) => `the ${BILLING_SOURCES[provider]}`);

  const when = `${fmtMDY(generated.date)}, ${generated.time}`;
  const meta = [`Generated ${when}`, data.timezone];

  if (providers.length) meta.push(`Provider ${providers.join(", ")}`);
  if (regions.length) meta.push(`Region ${regions.join(", ")}`);
  if (files.length) meta.push(files.join(", "));

  const w = data.warnings;
  const lines = [
    meta.join(" · "),
    `Estimates priced from local transcripts. Check ${joinNames(bills) || `the ${BILLING_SOURCES.vertex}`} for real numbers.`,
  ];

  if (w.unknownModels.length) lines.push(`Unknown models priced at $0: ${w.unknownModels.join(", ")}`);
  if (w.notInRegion.length) lines.push(`Not offered at the endpoint: ${w.notInRegion.join(", ")}`);

  if (w.archivedTranscripts > 0) {
    lines.push(`Includes ${plural(w.archivedTranscripts, "deleted transcript")} kept in the usage store.`);
  }

  if (w.skippedUndated > 0)
    lines.push(`${plural(w.skippedUndated, "message")} with a missing or implausible date left out of the charts.`);

  const extra = w.surcharges;

  if (extra?.fast.messages) {
    lines.push(`Fast mode added ${usd(extra.fast.usd)} over ${plural(extra.fast.messages, "message")}.`);
  }

  if (extra?.usGeo.messages) {
    lines.push(`US-only inference added ${usd(extra.usGeo.usd)} over ${plural(extra.usGeo.messages, "message")}.`);
  }

  if (extra?.webSearch.searches) {
    const n = extra.webSearch.searches;
    lines.push(`Web search added ${usd(extra.webSearch.usd)} for ${count(n)} ${n === 1 ? "search" : "searches"}.`);
  }

  if (extra?.fastWithoutMode.length) {
    lines.push(
      `Marked fast, but the model has no fast mode. Priced at the standard rate: ${extra.fastWithoutMode.join(", ")}`,
    );
  }

  return lines;
}
