export const FAMILIES = ["opus", "sonnet", "haiku"];

// Family and version from a model id, e.g. "claude-sonnet-4-5@20250929".
export function parseModel(id: string) {
  const core = id
    .toLowerCase()
    .replace(/^.*claude-/, "")
    .replace(/\[.*$/, "")
    .replace(/@.*$/, "")
    .replace(/-v\d+(:\d+)?$/, "")
    .replace(/-latest$/, "")
    .replace(/-\d{8}$/, "")
    .replaceAll(".", "-");
  const parts = core.split("-");
  const family = parts.find((p) => FAMILIES.includes(p)) ?? null;

  if (!family) {
    return { family: null, version: [] as number[], name: id };
  }

  const version = parts.filter((p) => /^\d{1,2}$/.test(p)).map(Number);
  const label = family[0].toUpperCase() + family.slice(1);

  return {
    family,
    version,
    name: version.length ? `${label} ${version.join(".")}` : label,
  };
}

export function compareVersionsDesc(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (b[i] ?? 0) - (a[i] ?? 0);
    if (diff) return diff;
  }

  return 0;
}
