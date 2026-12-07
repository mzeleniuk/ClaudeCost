import { isRangeId } from "./range.ts";
import type { Dashboard, Filters } from "./dashboard.ts";
import { allOn } from "./filters.ts";

/**
 * Active indices from a hash list like "0.2.3". A missing key means all on,
 * an empty value means all off. A value with no valid index is ignored, so
 * a mistyped hash shows everything rather than nothing.
 */
export function readActive(params: URLSearchParams, key: string, n: number) {
  const raw = params.get(key);
  if (raw === null) return allOn(n);

  const on = Array.from({ length: n }, () => false);
  if (raw === "") return on;

  let valid = false;

  for (const part of raw.split(".")) {
    if (!/^\d+$/.test(part)) continue;

    const i = Number(part);

    if (i < n) {
      on[i] = true;
      valid = true;
    }
  }

  return valid ? on : allOn(n);
}

// The filters for a location hash like "#range=all&profile=0".
export function parseHash(dash: Dashboard, hash: string): Filters {
  const { n } = dash;
  const params = new URLSearchParams(hash.slice(1));
  const range = params.get("range");
  const rawProfile = params.get("profile") ?? "";
  const profile = /^\d+$/.test(rawProfile) ? Number(rawProfile) : -1;

  return {
    range: isRangeId(range) ? range : dash.defaultRange,
    profile: profile < n.profiles ? profile : -1,
    modelOn: readActive(params, "models", n.models),
    projectOn: readActive(params, "projects", n.projects),
  };
}

const activeList = (on: readonly boolean[]) => on.flatMap((v, i) => (v ? [i] : [])).join(".");

// The location hash for the state. It keeps the keys the state does not own, such as theme.
export function formatHash(dash: Dashboard, hash: string) {
  const { state } = dash;
  const params = new URLSearchParams(hash.slice(1));
  for (const key of ["range", "profile", "models", "projects"]) params.delete(key);

  if (state.range !== dash.defaultRange) params.set("range", state.range);
  if (state.profile >= 0) params.set("profile", String(state.profile));
  if (state.modelOn.includes(false)) params.set("models", activeList(state.modelOn));
  if (state.projectOn.includes(false)) params.set("projects", activeList(state.projectOn));

  const text = params.toString();
  return text ? `#${text}` : "";
}
