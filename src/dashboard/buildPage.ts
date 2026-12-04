import path from "node:path";

import { build, type Rolldown } from "vite";

/**
 * The dashboard page built in memory, for source runs. Compiled runs read the
 * page.html that npm run build wrote instead, so this module and Vite never
 * load there.
 */
export async function buildPage() {
  const result = await build({
    configFile: path.join(import.meta.dirname, "vite.config.ts"),
    configLoader: "native",
    logLevel: "silent",
    build: { write: false },
  });

  const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
  const page = outputs.flatMap((output) => output.output).find((file) => file.fileName === "page.html");

  if (page?.type !== "asset") throw new Error("the dashboard build wrote no page.html.");
  return String(page.source);
}
