import { locateTranscript } from "./dashboard/collect.ts";
import { createProjectDecoder } from "./dashboard/projects.ts";
import type { Totals, UsageEvent } from "./types.ts";

/**
 * Build a function that names the project folder an event's transcript sits
 * in, for grouping by project. `dirs` are the transcript directories the
 * events were read from.
 */
export function projectFolderOf(dirs: string[]) {
  const folders: Map<string, string> = new Map();

  return (event: UsageEvent) => {
    let folder = folders.get(event.file);

    if (folder === undefined) {
      folder = locateTranscript(dirs, event.file).folder;
      folders.set(event.file, folder);
    }

    return folder;
  };
}

/**
 * Rename groups keyed by project folder to the project's label, as the
 * dashboard shows it. Two folders can share a label, for example two
 * directories named "app". Those keep the folder name in brackets, so
 * projects are never merged.
 */
export function labelProjects(
  groups: Map<string, Totals>,
  decodeProject = createProjectDecoder(),
): Map<string, Totals> {
  const labels = [...groups.keys()].map((folder) => ({ folder, label: decodeProject(folder).label }));
  const counts: Map<string, number> = new Map();

  for (const { label } of labels) counts.set(label, (counts.get(label) ?? 0) + 1);

  return new Map(
    labels.map(({ folder, label }) => [
      (counts.get(label) ?? 0) > 1 ? `${label} (${folder})` : label,
      groups.get(folder) as Totals,
    ]),
  );
}
