// The check of ark-setup.lock: a lock records, for every piece of the agent setup that a tool
// wrote, a hash of what the piece owns. The hashes hold the tool's version (the pieces pin it), so
// they differ between two versions, and any value would pass if they were simply normalised. So
// each hash is checked against the piece it stands for, by the side's own setup code, and only the
// result is compared: `<setup hash ok>`, or `<setup hash wrong for claude.mcp.adr>`.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runProcess } from "./observe.mjs";

const CHILD = fileURLToPath(new URL("./setup-lock-child.mjs", import.meta.url));
const LOCKS = /(^|\/)(ark-setup\.lock|\.git\/ark\/setup\.json)$/;

/** Whether a raw observation touched a setup lock: only then is the check worth running. */
export function touchesLock(raw) {
  const paths = [
    ...raw.files.map((f) => f.path),
    ...raw.staged.map((f) => f.path),
    ...raw.commits.flatMap((c) => c.files.map((f) => f.path)),
  ];
  return paths.some((p) => LOCKS.test(p));
}

/**
 * A side's check, for packages laid out as an npm install or the workspace: `<dir>/adr` and
 * `<dir>/issues` hold package.json and dist/. Returns the results for a raw observation, or
 * undefined when it touched no lock.
 */
export function setupChecker(adrDir, issuesDir) {
  return async (repo, env, raw) => {
    if (!touchesLock(raw)) return undefined;
    const r = await runProcess(process.execPath, [CHILD, adrDir, issuesDir], { cwd: repo, env });
    if (r.code !== 0) throw new Error(`the setup lock check failed: ${r.stderr.trim()}`);
    return JSON.parse(r.stdout);
  };
}

/** The package directories of a side whose commands are `node <pkg>/dist/<cli>.js [<tool>]` (the script is the commands' second item, whether it is adr's, issues' or ark's). */
export function packageDirsOf(commands) {
  const dir = (tool) => join(commands[tool][1], "../..");
  return [dir("adr"), dir("issues")];
}
