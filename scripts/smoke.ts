import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The tests run the TypeScript sources. This runs the compiled CLI, which is
// what the installed claude-cost command starts, on the test fixtures.
const root = path.resolve(import.meta.dirname, "..");
const bin = path.join(root, "dist/bin/claude-cost.js");
const base = ["--dir", path.join(root, "test/fixtures"), "--no-cache", "--provider", "vertex", "--region", "global"];

const table = execFileSync(process.execPath, [bin, ...base, "--by-model"], { encoding: "utf8" });
if (!table.includes("claude-sonnet-4")) throw new Error(`the compiled CLI printed no usage:\n${table}`);

const out = fs.mkdtempSync(path.join(os.tmpdir(), "claude-cost-smoke-"));

// Checks the module script of a dashboard that a compiled CLI wrote.
function checkDashboard(file: string, label: string) {
  const html = fs.readFileSync(file, "utf8");
  const script = /<script type="module"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];

  if (!script) throw new Error(`the ${label} dashboard has no module script`);

  // Fails on syntax the browser could not run, such as types left in the script.
  execFileSync(process.execPath, ["--check", "--input-type=module"], { input: script });
}

try {
  const file = path.join(out, "dashboard.html");
  execFileSync(process.execPath, [bin, ...base, "--dashboard", "--out", file], { encoding: "utf8" });
  checkDashboard(file, "compiled");

  // An installed copy has no node_modules, so it must never load Vite. It does
  // have the files that package.json lists, such as the pricing table.
  const installed = path.join(out, "installed");
  fs.mkdirSync(installed);

  for (const name of ["dist", "package.json", "pricing.config.json"]) {
    fs.cpSync(path.join(root, name), path.join(installed, name), { recursive: true });
  }

  const copied = path.join(out, "installed-dashboard.html");
  const copiedBin = path.join(installed, "dist/bin/claude-cost.js");

  execFileSync(process.execPath, [copiedBin, ...base, "--dashboard", "--out", copied], { encoding: "utf8" });
  checkDashboard(copied, "installed");
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}

console.log("smoke: compiled CLI and dashboard run");
