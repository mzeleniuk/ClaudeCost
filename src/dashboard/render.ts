import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { DashboardData } from "../types.ts";

// The folder this module runs from: src/dashboard for source runs, and
// dist/src/dashboard for compiled runs, where npm run build writes page.html.
const DIR = import.meta.dirname;

// Marker in the page that the data replaces. It must appear exactly once.
const DATA = "__DATA__";

interface PageBuilder {
  buildPage: () => Promise<string>;
}

/**
 * JSON that is safe inside a <script> element. Escaping `<` keeps the data
 * from closing the element early, and U+2028/U+2029 are escaped for old
 * parsers that treat them as line ends.
 */
export function scriptSafeJson(value: unknown) {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

// A dev dependency that is not installed. A missing file of our own reads
// "Cannot find module" instead, and keeps its own message.
function missingPackage(error: unknown) {
  return (
    (error as NodeJS.ErrnoException).code === "ERR_MODULE_NOT_FOUND" &&
    (error as Error).message.startsWith("Cannot find package")
  );
}

/**
 * The page with styles, script and favicons inlined. Compiled runs read the
 * page.html that npm run build wrote. Source runs build it with Vite instead
 * of reading a possibly stale build. The import goes through a URL so tsc
 * neither follows nor emits buildPage.ts, which needs the dev dependencies.
 */
async function readPage(dir: string) {
  const built = path.join(dir, "page.html");
  if (fs.existsSync(built)) return fs.readFileSync(built, "utf8");

  // A compiled folder has no buildPage.ts, so page.html is missing from the build.
  const builder = path.join(dir, "buildPage.ts");
  if (!fs.existsSync(builder)) throw new Error(`${built} is missing. Run npm run build.`);

  try {
    const { buildPage } = (await import(pathToFileURL(builder).href)) as PageBuilder;
    return await buildPage();
  } catch (error) {
    if (!missingPackage(error)) throw error;
    throw new Error("the dashboard is built from source with Vite. Run npm ci first.", { cause: error });
  }
}

/**
 * The dashboard page with the data inlined, so the file works offline and
 * from file://. The data goes in through a function, so `$` patterns in it
 * are never read as replacement patterns.
 */
export async function renderDashboard(data: DashboardData, { dir = DIR }: { dir?: string } = {}) {
  const page = await readPage(dir);

  if (page.split(DATA).length !== 2) {
    throw new Error(`dashboard page must contain ${DATA} exactly once.`);
  }

  return page.replace(DATA, () => scriptSafeJson(data));
}
