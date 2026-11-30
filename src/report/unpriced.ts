// The models a scan used that the endpoint of `region` does not offer.
export interface NotInRegion {
  region: string;
  models: string[];
}

export interface Unpriced {
  pricingFile: string;
  models: string[];
}

/**
 * One stderr warning for each region with models its endpoint does not offer.
 * A table and a JSON report list these themselves. A CSV report cannot, so it
 * warns here. Profiles that share a region share a line.
 */
export function notInRegionMessages(entries: NotInRegion[]): string[] {
  const byRegion: Map<string, Set<string>> = new Map();

  for (const { region, models } of entries) {
    const listed = byRegion.get(region) ?? new Set<string>();

    for (const model of models) listed.add(model);
    byRegion.set(region, listed);
  }

  return [...byRegion]
    .filter(([, listed]) => listed.size)
    .map(
      ([region, listed]) =>
        `claude-cost: warning: not offered at the ${region} endpoint, priced at ${region} rates anyway, so check your region setting: ${[...listed].join(", ")}`,
    );
}

/**
 * One stderr line for each pricing file that lacks models the run used.
 * Profiles that share a pricing file share a line. With `strict` the line is
 * an error, because the run then exits with status 1.
 */
export function unpricedMessages(entries: Unpriced[], { strict }: { strict: boolean }): string[] {
  const byFile: Map<string, Set<string>> = new Map();

  for (const { pricingFile, models } of entries) {
    const missing = byFile.get(pricingFile) ?? new Set<string>();

    for (const model of models) missing.add(model);
    byFile.set(pricingFile, missing);
  }

  const level = strict ? "error" : "warning";

  return [...byFile]
    .filter(([, missing]) => missing.size)
    .map(
      ([pricingFile, missing]) =>
        `claude-cost: ${level}: models missing from ${pricingFile} are priced at $0: ${[...missing].join(", ")}`,
    );
}
