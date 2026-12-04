import { isRangeId } from "./range.ts";
import type { Dashboard } from "./dashboard.ts";

/**
 * Active indices from a hash list like "0.2.3". A missing key means all on,
 * an empty value means all off. A value with no valid index is ignored, so
 * a mistyped hash shows everything rather than nothing.
 */
export function readActive(params: URLSearchParams, key: string, n: number) {
  const raw = params.get(key);
  const all = () => Array.from({ length: n }, () => true);

  if (raw === null) return all();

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

  return valid ? on : all();
}

// Set the state from a location hash like "#range=all&profile=0".
export function readHash(dash: Dashboard, hash: string) {
  const { state, n } = dash;
  const params = new URLSearchParams(hash.slice(1));
  const range = params.get("range");
  state.range = isRangeId(range) ? range : dash.defaultRange;
  const rawProfile = params.get("profile") ?? "";
  const profile = /^\d+$/.test(rawProfile) ? Number(rawProfile) : -1;
  state.profile = profile < n.profiles ? profile : -1;
  // Edit the arrays in place, the sidebar rows hold on to them.
  state.modelOn.splice(0, n.models, ...readActive(params, "models", n.models));
  state.projectOn.splice(0, n.projects, ...readActive(params, "projects", n.projects));
}

const activeList = (on: boolean[]) => on.flatMap((v, i) => (v ? [i] : [])).join(".");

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
