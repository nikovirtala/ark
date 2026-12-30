// The two sides of a comparison, and the one place that chooses them. What runs for each tool of a
// side is data: a command and its leading arguments, so ark-package/3.5 can add `node ark.js adr`
// and 3.7 a packed install, and 7.1 a second baseline, by changing `resolveSides` and nothing else.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ALLOWED_DIFFERENCES } from "./allowed.mjs";
import { BASELINE_VERSION, installBaseline } from "./baseline.mjs";
import { packageDirsOf, setupChecker } from "./setup-lock.mjs";
import { CLI_FILES, PACKAGE_DIRS, WORKSPACE_ROOT, workspacePath } from "./workspace.mjs";

export { WORKSPACE_ROOT };

/**
 * @typedef {object} Side
 * @property {string} name       "baseline" or "candidate", for reports.
 * @property {Record<string, string[]>} commands  tool name ("adr", "issues") -> command and leading args.
 * @property {Record<string, string>} versions  Each tool's version (adr, issues, ledger), which it
 *   prints and writes about itself; normalised to `<version of adr>` and so on.
 * @property {Record<string, string>} [env]  Variables for this side's runs only.
 * @property {number} [timeoutMs]  How long one command may run (default 120 s).
 * @property {Function} [checkSetup]  Checks the hashes of a setup lock with the side's own code.
 */

/** The published tools at BASELINE_VERSION, installed outside the workspace. */
export async function baselineSide(options = {}) {
  const installed = await installBaseline({ version: BASELINE_VERSION, ...options });
  return withChecker({
    name: "baseline",
    commands: Object.fromEntries(
      Object.entries(installed.scripts).map(([tool, script]) => [tool, [process.execPath, script]]),
    ),
    versions: installed.versions,
  });
}

/** The workspace build of adr and issues (`pnpm build` first). */
export async function candidateSide({ root = WORKSPACE_ROOT } = {}) {
  for (const tool of ["adr", "issues", "ledger"]) {
    workspacePath(PACKAGE_DIRS[tool], { root, what: `package directory of ${tool}` });
  }
  for (const tool of ["adr", "issues"]) {
    if (!existsSync(join(root, PACKAGE_DIRS[tool], CLI_FILES[tool]))) {
      throw new Error(
        `${PACKAGE_DIRS[tool]}/${CLI_FILES[tool]} is missing; run \`pnpm build\` first`,
      );
    }
  }
  const read = async (pkg) =>
    JSON.parse(await readFile(join(root, PACKAGE_DIRS[pkg], "package.json"), "utf8")).version;
  return withChecker({
    name: "candidate",
    commands: {
      adr: [process.execPath, join(root, PACKAGE_DIRS.adr, CLI_FILES.adr)],
      issues: [process.execPath, join(root, PACKAGE_DIRS.issues, CLI_FILES.issues)],
    },
    versions: {
      adr: await read("adr"),
      issues: await read("issues"),
      ledger: await read("ledger"),
    },
  });
}

/** A side of `node <pkg>/dist/cli.js` commands, with the setup lock check of its own packages. */
export function withChecker(side) {
  return { ...side, checkSetup: setupChecker(...packageDirsOf(side.commands)) };
}

/**
 * The sides of a run, and the list of allowed differences that goes with them. `self` compares
 * the baseline with itself (the normalisation must show no difference).
 */
export async function resolveSides({ self = false, baseline: baselineOptions } = {}) {
  const baseline = await baselineSide(baselineOptions);
  const candidate = self ? { ...baseline, name: "baseline again" } : await candidateSide();
  return { baseline, candidate, allowed: self ? [] : ALLOWED_DIFFERENCES };
}
