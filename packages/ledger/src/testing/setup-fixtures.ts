import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Fixture repositories for the generic agent setup (R11, docs/03-setup-v1.md "Every other
 * repository"): repositories that are not ark, in which a tool's `init --setup` must write a setup
 * that installs, runs and refers to nothing of ark's. A tool's tests run the same checks over
 * {@link SETUP_FIXTURES} against its own build, so the contract lives in one place; a new fixture is
 * one entry here, and every tool's suite picks it up.
 */
export interface SetupFixture {
  /** What the fixture stands for, for the test's name. */
  readonly name: string;
  /** The repository's first commit: path to content. */
  readonly files: Readonly<Record<string, string>>;
  /** Extra arguments for `init --setup --no-commit`, e.g. `--prepare`. */
  readonly initArgs?: readonly string[];
  /** The package managers whose `install` must succeed; none without a `package.json`. */
  readonly install: readonly ("npm" | "pnpm")[];
  /** The harnesses the fixture's setup is written for; default both. */
  readonly harnesses?: readonly ("claude" | "kiro")[];
  /** `scripts.prepare` the repository must have after init (`null`: none); `undefined` is unchecked. */
  readonly prepare?: string | null;
  /** Whether init must leave the repository without a `package.json`. */
  readonly noPackageJson?: boolean;
}

/** A JavaScript repository's manifest, the shape of a small site or library. */
const manifest = (extra: Record<string, unknown> = {}): string =>
  `${JSON.stringify({ name: "fixture", version: "0.0.0", private: true, ...extra }, null, 2)}\n`;

/** Every fixture a tool's setup is checked against. Add one here to cover a new kind of repository. */
export const SETUP_FIXTURES: readonly SetupFixture[] = [
  {
    // The blog that found ?74: a site with its own build, no ark scripts, no other tool's log.
    name: "a JavaScript repository that uses only this tool and has no ark scripts",
    files: {
      "README.md": "# blog\n",
      "package.json": manifest({ scripts: { build: "echo build" } }),
      "src/app.ts": "export {};\n",
    },
    install: ["npm", "pnpm"],
    prepare: null,
  },
  {
    name: "a JavaScript repository with a prepare script of its own, asked for another",
    files: {
      "README.md": "# app\n",
      "package.json": manifest({ scripts: { prepare: "node scripts/prepare.mjs" } }),
      "scripts/prepare.mjs": "console.log('prepared');\n",
      "src/app.ts": "export {};\n",
    },
    initArgs: ["--prepare"],
    install: ["npm", "pnpm"],
    prepare: "node scripts/prepare.mjs",
  },
  {
    name: "a repository without a package.json, asked for a prepare script",
    files: { "README.md": "# docs\n", "src/app.ts": "export {};\n" },
    initArgs: ["--prepare"],
    install: [],
    noPackageJson: true,
  },
  {
    name: "a repository that uses only Kiro",
    files: {
      "README.md": "# kiro\n",
      "package.json": manifest(),
      ".kiro/steering/notes.md": "# notes\n",
      "src/app.ts": "export {};\n",
    },
    install: ["npm"],
    harnesses: ["kiro"],
    prepare: null,
  },
];

/** One file of a work tree: its content hash and whether it is executable. */
export interface FileState {
  readonly sha: string;
  readonly executable: boolean;
}

/** Every file under `root` but `.git`, `node_modules` and lockfiles an install writes. */
export function snapshotTree(root: string): Map<string, FileState> {
  const out = new Map<string, FileState>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if ([".git", "node_modules"].includes(entry.name) && prefix === "") continue;
      const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else {
        out.set(rel, {
          sha: createHash("sha256").update(readFileSync(full)).digest("hex"),
          executable: (statSync(full).mode & 0o111) !== 0,
        });
      }
    }
  };
  walk(root, "");
  return out;
}

/** The paths whose content or mode differ between two snapshots, sorted. */
export function changedPaths(
  before: ReadonlyMap<string, FileState>,
  after: ReadonlyMap<string, FileState>,
): string[] {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths]
    .filter((p) => {
      const a = before.get(p);
      const b = after.get(p);
      return a === undefined || b === undefined || a.sha !== b.sha || a.executable !== b.executable;
    })
    .sort();
}

/** `git <args>` in `root`, hermetic like the temp repos; returns trimmed stdout. */
export function gitOut(root: string, env: NodeJS.ProcessEnv, args: readonly string[]): string {
  const r = spawnSync("git", [...args], {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

/** The result of `<manager> install` in `root`. */
export interface InstallRun {
  readonly manager: "npm" | "pnpm";
  /** The exit status; `null` when the process could not run, with the reason in `error`. */
  readonly status: number | null;
  /** The spawn error's message when the manager could not run (not on PATH, say), else `null`. */
  readonly error: string | null;
  readonly output: string;
}

/**
 * Runs `<manager> install` in `root` without the network (the fixtures have no dependencies), so
 * any failure is the repository's own: a `prepare` script that doesn't exist, as in ?74. A manager
 * that can't be started is reported in `error`, never skipped: the caller must fail on it.
 */
export function runInstall(
  root: string,
  manager: "npm" | "pnpm",
  env: NodeJS.ProcessEnv,
): InstallRun {
  const args =
    manager === "npm"
      ? ["install", "--offline", "--no-audit", "--no-fund"]
      : ["install", "--ignore-workspace", "--offline"];
  const r = spawnSync(manager, args, {
    cwd: root,
    env: { ...process.env, ...env, CI: "true" },
    encoding: "utf8",
  });
  return {
    manager,
    status: r.status,
    error: r.error === undefined ? null : r.error.message,
    output: `${r.stdout ?? ""}${r.stderr ?? ""}`,
  };
}
