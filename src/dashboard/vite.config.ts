import fs from "node:fs";
import path from "node:path";

import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const PAGE = path.join(import.meta.dirname, "page");
const FIXTURE = path.join(import.meta.dirname, "../../test/fixtures/dashboard-data.json");

// Favicon markers in index.html, each replaced by a data: URL of a PNG in page/icons.
const ICONS = {
  __ICON_16__: "favicon-16x16.png",
  __ICON_32__: "favicon-32x32.png",
  __ICON_180__: "apple-touch-icon.png",
};

// Vite inlines no <link rel="icon">, so the markers are replaced here.
function inlineIcons(): Plugin {
  return {
    name: "claude-cost:inline-icons",
    transformIndexHtml(html) {
      for (const [marker, file] of Object.entries(ICONS)) {
        const png = fs.readFileSync(path.join(PAGE, "icons", file));
        html = html.replace(marker, () => `data:image/png;base64,${png.toString("base64")}`);
      }

      return html;
    },
  };
}

// The dev server has no CLI to put data in, so it serves the sample fixture.
function fixtureData(): Plugin {
  return {
    name: "claude-cost:fixture-data",
    apply: "serve",
    transformIndexHtml(html) {
      return html.replace("__DATA__", () => fs.readFileSync(FIXTURE, "utf8").replaceAll("<", "\\u003c"));
    },
  };
}

/**
 * Write the page as page.html, so a build is never mistaken for the source
 * index.html. Vite moves the module script into <head>, so put it back at the
 * end of <body>, after the data element it reads, on its own line. Rolldown
 * does not allow assigning bundle keys, so the page is emitted again under its
 * new name.
 */
function pageFile(): Plugin {
  return {
    name: "claude-cost:page-file",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const page = bundle["index.html"];
        if (page?.type !== "asset") return;

        const html = String(page.source);
        const script = /<script type="module"[^>]*>[\s\S]*?<\/script>\n?/.exec(html);
        if (!script) throw new Error("the dashboard build has no module script.");

        const rest = html.slice(0, script.index) + html.slice(script.index + script[0].length);
        delete bundle["index.html"];

        this.emitFile({
          type: "asset",
          fileName: "page.html",
          source: rest.replace(
            /( *)<\/body>/,
            (_end, indent: string) => `${indent}  ${script[0].trimEnd()}\n${indent}</body>`,
          ),
        });
      },
    },
  };
}

export default defineConfig({
  root: PAGE,
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  logLevel: "warn",
  plugins: [fixtureData(), inlineIcons(), viteSingleFile({ removeViteModuleLoader: true }), pageFile()],
  build: {
    target: "es2024",
    // Browsers with light-dark(), so the minifier adds no --lightningcss-* fallbacks.
    cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"],
    outDir: path.join(import.meta.dirname, "../../dist/src/dashboard"),
    // tsc has already written the CLI into the same folder.
    emptyOutDir: false,
  },
});
