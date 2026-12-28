// The two sides of a comparison. What runs for each tool of a side is data: a command and its
// leading arguments, so ark-package/3.5 can add `node ark.js adr` and 3.7 a packed install.

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { installBaseline } from "./baseline.mjs";

export const WORKSPACE_ROOT = fileURLToPath(new URL("../..", import.meta.url));

/**
 * @typedef {object} Side
 * @property {string} name       "baseline" or "candidate", for reports.
 * @property {Record<string, string[]>} commands  tool name ("adr", "issues") -> command and leading args.
 * @property {string[]} versions Version numbers this side prints; each is normalised to <version>.
 */

/** The published 0.12.0 tools, installed outside the workspace. */
export async function baselineSide(options) {
  const installed = await installBaseline(options);
  return {
    name: "baseline",
    commands: Object.fromEntries(
      Object.entries(installed.scripts).map(([tool, script]) => [tool, [process.execPath, script]]),
    ),
    versions: [installed.version],
  };
}

/** The workspace build of adr and issues (`pnpm build` first). */
export async function candidateSide({ root = WORKSPACE_ROOT } = {}) {
  const read = async (tool) => {
    const { readFile } = await import("node:fs/promises");
    return JSON.parse(await readFile(join(root, "packages", tool, "package.json"), "utf8")).version;
  };
  return {
    name: "candidate",
    commands: {
      adr: [process.execPath, join(root, "packages/adr/dist/cli.js")],
      issues: [process.execPath, join(root, "packages/issues/dist/cli.js")],
    },
    versions: [...new Set([await read("adr"), await read("issues")])],
  };
}
