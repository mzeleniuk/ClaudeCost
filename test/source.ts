import { stripTypeScriptTypes } from "node:module";

/**
 * TypeScript source with its types removed. stripTypeScriptTypes warns that it
 * is experimental, so drop only that one warning.
 */
export function stripTypes(source: string) {
  // oxlint-disable-next-line typescript/unbound-method -- called on process below and restored as is
  const emitWarning = process.emitWarning;

  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    if (String(warning).includes("stripTypeScriptTypes")) return;
    (emitWarning as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;

  try {
    return stripTypeScriptTypes(source);
  } finally {
    process.emitWarning = emitWarning;
  }
}
