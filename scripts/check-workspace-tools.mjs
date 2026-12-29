// Checks that `pnpm exec adr` and `pnpm exec issues` run code from this workspace's packages/.
// ADR-0017 has CI prove the workspace build on ark's own logs (the verify steps, the doctor report,
// the tests), and those steps call the tools by name. If the name ran a published release instead
// (an override in pnpm-workspace.yaml, a dependency on a version), they would prove nothing.
//
// It asks each tool which file it runs: a preload, named in NODE_OPTIONS, prints the entry script
// of every node process that `pnpm exec <tool> --version` starts, and the last one is the tool's.
// That file, with symlinks resolved, must be inside <root>/packages/.
//
//   node scripts/check-workspace-tools.mjs [--root <dir>]
//
// Needs `pnpm install && pnpm build`. Exit codes: 0 every tool is the workspace's, 1 one isn't,
// 2 a tool didn't run.
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The commands whose build CI's steps must prove. */
export const TOOLS = ["adr", "issues"];

const MARK = "ark-entry:";

/** The entry script that a run printed last, or `null` when none was printed. */
export function lastEntry(stderr) {
  const lines = stderr.split("\n").filter((l) => l.startsWith(MARK));
  return lines.length === 0 ? null : lines[lines.length - 1].slice(MARK.length);
}

/** Whether `file` is inside `<root>/packages/` once symlinks are resolved. */
export function inPackages(file, root) {
  const packages = join(realpathSync(root), "packages") + sep;
  return realpathSync(file).startsWith(packages);
}

/** The problems of each tool in `root`: what `pnpm exec <tool>` runs when it isn't in packages/. */
export function problemsIn(root) {
  const scratch = mkdtempSync(join(tmpdir(), "ark-entry-"));
  try {
    const preload = join(scratch, "entry.mjs");
    writeFileSync(preload, `process.stderr.write("${MARK}" + process.argv[1] + "\\n");\n`);
    const out = [];
    for (const tool of TOOLS) {
      const run = spawnSync("pnpm", ["exec", tool, "--version"], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` },
      });
      const entry = lastEntry(run.stderr ?? "");
      if (run.status !== 0 || entry === null) {
        out.push({
          tool,
          fatal: true,
          text: `pnpm exec ${tool} --version didn't run (exit ${run.status}); build first\n${(run.stderr ?? "").trim()}`,
        });
      } else if (!inPackages(entry, root)) {
        out.push({
          tool,
          fatal: false,
          text: `pnpm exec ${tool} runs ${realpathSync(entry)}, outside ${join(root, "packages")}`,
        });
      }
    }
    return out;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const root =
    args[0] === "--root" && args.length === 2
      ? resolve(args[1])
      : fileURLToPath(new URL("..", import.meta.url));
  const found = problemsIn(root);
  if (found.length > 0) {
    console.error(
      `${found.map((p) => p.text).join("\n")}\nCI's verify steps would not run the workspace build on ark's logs (ADR-0017).`,
    );
    process.exit(found.some((p) => p.fatal) ? 2 : 1);
  }
  console.log(`pnpm exec ${TOOLS.join(" and pnpm exec ")} run the workspace build.`);
}
