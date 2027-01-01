// The two sides of a comparison, and the one place that chooses them. What runs for each tool of a
// side is data: a command and its leading arguments. The candidate runs `adr` and `issues` either
// directly (`node dist/cli.js`) or through `ark` (`node dist/ark.js adr`), chosen by `via`
// (ark-package/3.5); the packed install (3.7) is a third way to make the candidate, and 7.1 a second
// baseline, by changing `resolveSides` and nothing else.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ALLOWED_DIFFERENCES } from "./allowed.mjs";
import { BASELINE_VERSION, installBaseline } from "./baseline.mjs";
import { installedBins, installedVersion } from "./packed.mjs";
import { packageDirsOf, setupChecker } from "./setup-lock.mjs";
import { CLI_FILES, PACKAGE_DIRS, WORKSPACE_ROOT, workspacePath } from "./workspace.mjs";

export { WORKSPACE_ROOT };

/**
 * @typedef {object} Side
 * @property {string} name       "baseline" or "candidate", for reports.
 * @property {Record<string, string[]>} commands  tool name ("adr", "issues") -> command and leading args.
 * @property {string[]} [ark]  The command that runs this side's `ark`, which the git hooks and merge
 *   drivers of a copy find in `node_modules/.bin` (runner.mjs `exposeArk`); the baseline has none.
 * @property {Record<string, string>} versions  Each tool's version (adr, issues, ledger, and the
 *   candidate's ark, which its git hooks pin), which it prints and writes about itself; normalised
 *   to `<version of adr>` and so on.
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

/** How the candidate runs a tool: its own binary (`direct`), or `ark <tool>` (`ark`). */
export const VIAS = Object.freeze(["direct", "ark"]);

/** The commands of the workspace build in `dir` (a root, or a copy's package folders), per `via`. */
export function workspaceCommands(via, script) {
  if (!VIAS.includes(via)) {
    throw new Error(`via must be one of ${VIAS.join(", ")}, not ${JSON.stringify(via)}`);
  }
  return via === "ark"
    ? {
        adr: [process.execPath, script("ark"), "adr"],
        issues: [process.execPath, script("ark"), "issues"],
      }
    : { adr: [process.execPath, script("adr")], issues: [process.execPath, script("issues")] };
}

/** The workspace build of adr and issues (`pnpm build` first), run directly or `via` ark. */
export async function candidateSide({ root = WORKSPACE_ROOT, via = "direct" } = {}) {
  for (const tool of ["adr", "issues", "ledger"]) {
    workspacePath(PACKAGE_DIRS[tool], { root, what: `package directory of ${tool}` });
  }
  for (const tool of via === "ark" ? ["ark"] : ["adr", "issues"]) {
    if (!existsSync(join(root, PACKAGE_DIRS[tool], CLI_FILES[tool]))) {
      throw new Error(
        `${PACKAGE_DIRS[tool]}/${CLI_FILES[tool]} is missing; run \`pnpm build\` first`,
      );
    }
  }
  const read = async (pkg) =>
    JSON.parse(await readFile(join(root, PACKAGE_DIRS[pkg], "package.json"), "utf8")).version;
  const script = (tool) => join(root, PACKAGE_DIRS[tool], CLI_FILES[tool]);
  if (!existsSync(script("ark"))) {
    throw new Error(`${PACKAGE_DIRS.ark}/${CLI_FILES.ark} is missing; run \`pnpm build\` first`);
  }
  return withChecker({
    name: via === "ark" ? "candidate (ark)" : "candidate",
    commands: workspaceCommands(via, script),
    ark: [process.execPath, script("ark")],
    versions: {
      adr: await read("adr"),
      issues: await read("issues"),
      ark: await read("ark"),
      ledger: await read("ledger"),
    },
  });
}

/**
 * The packed package as installed by npm in `dir` (an empty directory outside the workspace, see
 * packed.mjs), run `via` its bins `adr` and `issues`, or `ark adr` and `ark issues`: the files that
 * `node_modules/.bin/{ark,adr,issues}` lead to. Nothing of the workspace is on its path. ledger is
 * inside the package, so its version is the workspace's, the one the bundle was built from.
 */
export async function packedSide({ dir, via = "direct", root = WORKSPACE_ROOT }) {
  const bins = installedBins(dir);
  const version = await installedVersion(dir);
  const ledger = JSON.parse(
    await readFile(join(root, PACKAGE_DIRS.ledger, "package.json"), "utf8"),
  ).version;
  return withChecker({
    name: via === "ark" ? "candidate (packed, ark)" : "candidate (packed)",
    commands: workspaceCommands(via, (tool) => bins[tool]),
    ark: [process.execPath, bins.ark],
    versions: { adr: version, issues: version, ark: version, ledger },
  });
}

/** A side of `node <pkg>/dist/<cli>.js [<tool>]` commands, with the setup lock check of its own packages. */
export function withChecker(side) {
  return { ...side, checkSetup: setupChecker(...packageDirsOf(side.commands)) };
}

/**
 * The sides of a run, and the list of allowed differences that goes with them. `self` compares
 * the baseline with itself (the normalisation must show no difference).
 */
export async function resolveSides({
  self = false,
  via = "direct",
  packed,
  baseline: baselineOptions,
} = {}) {
  const baseline = await baselineSide(baselineOptions);
  const candidate = self
    ? { ...baseline, name: "baseline again" }
    : packed === undefined
      ? await candidateSide({ via })
      : await packedSide({ dir: packed, via });
  return { baseline, candidate, allowed: self ? [] : ALLOWED_DIFFERENCES };
}
