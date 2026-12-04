import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

fs.chmodSync(path.join(root, "dist/bin/claude-cost.js"), 0o755);
