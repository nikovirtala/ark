// Enforces R9 (docs/03-setup-v1.md): running `init --setup` of the releases that ark pins
// reproduces ark's committed agent setup with no diff. ADR-0017 has ark run its own agent tooling
// from the previous release, and that release's `init` wrote the setup, so that is what this check
// runs: each tool at the exact version in `[setup.pins]` of its config (docs/adr/adr.toml,
// docs/issues/issues.toml), through npx, never the workspace build. It copies the committed setup
// inputs into a throwaway git repo, runs the pinned inits there, and fails if any written file
// (including ark-setup.lock) differs from what the repository ships, in its bytes or in its mode: a
// hook script that isn't 100755 never runs (?77).
//
// It needs the registry, or an npm cache that holds the pinned releases (npx runs with
// --prefer-offline, since a published version never changes). A registry that can't be reached
// fails with a message that says so, never as a difference in the setup. Exit codes: 0 the setup is
// reproduced, 1 it differs, 2 the check could not run.
// npx gets NPX_TIMEOUT_MS (90 s, or $ARK_R9_NPX_TIMEOUT_MS) for each release; a registry that
// doesn't answer in that time is reported as such, with exit 2.
//
// The pinned adr and issues depend on ledger by a range (adr 0.12.0: ^0.21.0), so a new ledger
// release can change what their init writes without a commit here. Pinning ledger too would need a
// lockfile for each pin, regenerated with every pin bump; the comparison with 0.12.0 keeps one for
// its own version (scripts/parity/baseline-locks/), which this check must not depend on. So when the
// setup differs or init fails, the message names the ledger that was used and says it may be why.
//
//   node scripts/check-agent-setup.mjs [--repo <dir>]
//
// --repo names the repository whose HEAD is checked (default: this one); the tests use a copy.
// Nothing needs building first: the workspace is not run. So a change to the workspace's own
// templates doesn't show here. The tests of ledger's setup code and the comparison with 0.12.0
// (scripts/parity/) see it, and the pin bump regenerates the files with the new release (ADR-0038).
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PINS, readPins } from "./bump-ark-pins.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

/**
 * The tools whose pinned release writes ark's setup, in the order they run: the pin's name in
 * `[setup.pins]`, the config that holds it, the npm package and the command it installs, and the
 * arguments that write the setup. A package that replaces both (ark-package/6.14) changes this
 * list and nothing else.
 */
export const SETUP_TOOLS = [
  {
    pin: "adr",
    config: "docs/adr/adr.toml",
    package: PINS.adr,
    command: "adr",
    args: ["init", "--setup", "--no-commit"],
  },
  {
    pin: "issues",
    config: "docs/issues/issues.toml",
    package: PINS.issues,
    command: "issues",
    args: ["init", "--setup", "--no-commit"],
  },
];

// The files init writes that must match the committed fixture, byte for byte.
const SETUP_FILES = [
  ".mcp.json",
  ".claude/settings.json",
  ".claude/hooks/session-start.sh",
  ".claude/hooks/before-edit.sh",
  ".kiro/settings/mcp.json",
  ".kiro/hooks/session-start.kiro.hook.json",
  ".kiro/hooks/before-edit.kiro.hook.json",
  ".kiro/hooks/session-start.sh",
  ".kiro/hooks/before-edit.sh",
  ".kiro/hooks/protect-logs.kiro.hook.json",
  ".kiro/hooks/protect-logs.sh",
  ".kiro/skills/adr/SKILL.md",
  ".kiro/skills/issues/SKILL.md",
  "AGENTS.md",
  "package.json",
  ".gitattributes",
  "ark-setup.lock",
];

/**
 * The files whose committed form differs from what init wrote. `want` and `got` map each file to
 * `{ text, mode }`, `got` being `null` for a file init did not write; `mode` is the git mode
 * (`100644` or `100755`). Content is compared first; a file with the same bytes but another mode
 * is reported too, since a hook script without its execute bit never runs.
 */
export function diffSetup(want, got) {
  const diffs = [];
  for (const [file, w] of Object.entries(want)) {
    const g = got[file] ?? null;
    if (g === null || g.text !== w.text) diffs.push(file);
    else if (g.mode !== w.mode) diffs.push(`${file} (mode ${g.mode}, committed ${w.mode})`);
  }
  return diffs;
}

/** The text of AGENTS.md without the pointer lines that `adr init` and `issues init` append. */
export function withoutPointers(text) {
  const kept = text
    .split("\n")
    .filter(
      (l) =>
        !l.startsWith("Architecture decisions in this repository are managed by adr:") &&
        !l.startsWith("Issues in this repository are tracked with issues:"),
    );
  return `${kept.join("\n").trimEnd()}\n`;
}

/**
 * The text of package.json without `scripts.prepare`, the one key init writes there (with ark's
 * `[setup] prepare`), so init writes it again. Every other key stays as committed.
 */
export function withoutPrepare(text) {
  const pkg = JSON.parse(text);
  if (pkg.scripts !== undefined) delete pkg.scripts.prepare;
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

/** Error codes and words with which npm says that it could not reach the registry. */
const UNREACHABLE =
  /\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|EPROTO|ERR_SOCKET_TIMEOUT|FETCH_ERROR)\b|network|fetch failed|socket hang up|\bE5\d\d\b|\bE429\b/i;

/** Whether the stderr of a failed npx run says the registry could not be reached. */
export function registryUnreachable(stderr) {
  return UNREACHABLE.test(stderr);
}

/** The pins of ark's two configs as committed: `{ adr: "0.12.0", issues: "0.12.0" }`. */
export function pinnedVersions(read) {
  const versions = {};
  for (const t of SETUP_TOOLS) {
    const pins = readPins(read(t.config));
    const version = pins?.[t.pin];
    if (version === undefined || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new CheckError(
        `${t.config} has no exact version for ${t.pin} under [setup.pins] (${JSON.stringify(version ?? null)}); ADR-0017 pins exact versions`,
      );
    }
    versions[t.pin] = version;
  }
  return versions;
}

/** A failure to run the check at all, as opposed to a setup that differs. */
export class CheckError extends Error {
  /** Whether the message should name the ledger that the pinned tools ran with. */
  withLedger;
  constructor(message, { withLedger = false } = {}) {
    super(message);
    this.withLedger = withLedger;
  }
}

const git = (cwd, args) =>
  execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString("utf8");

/** The git mode of the first entry of a `ls-tree` or `ls-files -s` run, or `null` when untracked. */
function gitMode(cwd, args) {
  const out = git(cwd, args).trim();
  return out === "" ? null : out.split(/\s+/)[0];
}

/** How long npx may take for one release, a cold cache included. */
export const NPX_TIMEOUT_MS = 90_000;

const timeoutOf = (env) => {
  const ms = Number(env.ARK_R9_NPX_TIMEOUT_MS);
  return Number.isInteger(ms) && ms > 0 ? ms : NPX_TIMEOUT_MS;
};

/** The environment of an npx run, and its limits. */
const npx = (env) => ({
  env: {
    ...env,
    // A published version never changes: use the cache without asking the registry again.
    npm_config_prefer_offline: "true",
    npm_config_update_notifier: "false",
    npm_config_audit: "false",
    npm_config_fund: "false",
  },
  encoding: "utf8",
  timeout: timeoutOf(env),
  killSignal: "SIGKILL",
});

/**
 * The ledger that npm installed for a tool at its pinned version, as `@nikovirtala/ledger@x.y.z`
 * or `@nikovirtala/ledger@unknown`. It asks npx for the path of the tool's command and looks for
 * ledger in the node_modules above it, as Node would.
 */
export function ledgerUsed(tool, version, env) {
  const run = spawnSync(
    "npx",
    ["--yes", "--package", `${tool.package}@${version}`, "-c", `command -v ${tool.command}`],
    { ...npx(env), cwd: tmpdir(), stdio: ["ignore", "pipe", "ignore"] },
  );
  const bin = run.status === 0 ? run.stdout.trim().split("\n").pop() : "";
  try {
    for (let d = dirname(realpathSync(bin)); d !== dirname(d); d = dirname(d)) {
      for (const manifest of [
        join(d, "node_modules/@nikovirtala/ledger/package.json"),
        join(d, "@nikovirtala/ledger/package.json"),
      ]) {
        try {
          return `@nikovirtala/ledger@${JSON.parse(readFileSync(manifest, "utf8")).version}`;
        } catch {
          // not here
        }
      }
    }
  } catch {
    // no command to look from
  }
  return "@nikovirtala/ledger@unknown";
}

/** What to add to a message about a setup that differs or an init that failed. */
export function ledgerNote(versions, env) {
  const ran = SETUP_TOOLS.map(
    (t) => `${t.package}@${versions[t.pin]} with ${ledgerUsed(t, versions[t.pin], env)}`,
  );
  return `Ran ${ran.join(" and ")}. These depend on ledger by a range, so a ledger release that came out after the pin may be the reason, with no commit here.`;
}

/** Runs a tool's `init` at its pinned version in `dir`, through npx. */
function runPinned(tool, version, dir, env) {
  const spec = `${tool.package}@${version}`;
  const run = spawnSync("npx", ["--yes", "--package", spec, "--", tool.command, ...tool.args], {
    ...npx(env),
    cwd: dir,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (run.error?.code === "ETIMEDOUT") {
    throw new CheckError(
      `the npm registry didn't answer in ${timeoutOf(env) / 1000} s, so ${spec} can't be run and the setup is not checked (this is not a difference in the setup; an npm cache that holds ${spec} also works)`,
    );
  }
  if (run.error !== undefined) {
    throw new CheckError(`can't run npx for ${spec}: ${run.error.message}`);
  }
  if (run.status !== 0) {
    const err = (run.stderr ?? "").trim();
    if (registryUnreachable(err)) {
      throw new CheckError(
        `the npm registry can't be reached, so ${spec} can't be run and the setup is not checked ` +
          `(this is not a difference in the setup; an npm cache that holds ${spec} also works):\n${err}`,
      );
    }
    throw new CheckError(
      `${tool.command} init of ${spec} exited ${run.status}, so the setup is not checked:\n${err}${(run.stdout ?? "").trim()}`,
      { withLedger: true },
    );
  }
}

/**
 * Checks the repository at `repo`: its HEAD's setup against what the pinned releases write.
 * Returns the files that differ; throws a CheckError when the check could not run.
 */
export async function checkSetup({ repo = root, env = process.env } = {}) {
  const show = (path) => git(repo, ["show", `HEAD:${path}`]);
  const versions = pinnedVersions(show);
  const dir = await mkdtemp(join(tmpdir(), "ark-r9-"));
  try {
    // Export the committed tree, then strip everything init writes so it writes it fresh.
    const tar = execFileSync("git", ["archive", "HEAD"], { cwd: repo, maxBuffer: 1 << 28 });
    execFileSync("tar", ["-x", "-C", dir], { input: tar });
    git(dir, ["init", "-q"]);
    git(dir, ["config", "user.email", "r9@example.com"]);
    git(dir, ["config", "user.name", "R9"]);
    // Pre-setup AGENTS.md and package.json, so the pointer lines and prepare are written fresh.
    // Each is the committed file without what init writes into it, so editing the rest of either
    // (a dependency update in package.json, say) doesn't fail this check.
    await writeFile(join(dir, "AGENTS.md"), withoutPointers(show("AGENTS.md")));
    await writeFile(join(dir, "package.json"), withoutPrepare(show("package.json")));
    for (const f of SETUP_FILES) {
      if (f === "AGENTS.md" || f === "package.json" || f === "ark-setup.lock") continue;
      await rm(join(dir, f), { force: true });
    }
    await rm(join(dir, ".claude/skills"), { recursive: true, force: true });
    await rm(join(dir, ".kiro/skills"), { recursive: true, force: true });
    await rm(join(dir, "ark-setup.lock"), { force: true });
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "-m", "base"]);

    try {
      for (const tool of SETUP_TOOLS) runPinned(tool, versions[tool.pin], dir, env);
    } catch (err) {
      if (err instanceof CheckError && err.withLedger) {
        throw new CheckError(`${err.message}\n${ledgerNote(versions, env)}`);
      }
      throw err;
    }

    const want = {};
    const got = {};
    for (const f of SETUP_FILES) {
      want[f] = {
        text: show(f),
        mode: gitMode(repo, ["ls-tree", "HEAD", "--", f]),
      };
      const text = await readFile(join(dir, f), "utf8").catch(() => null);
      // The mode init staged, and the file system's: both must agree with the committed one.
      const staged = gitMode(dir, ["ls-files", "-s", "--", f]);
      const onDisk = await stat(join(dir, f)).then(
        (s) => ((s.mode & 0o111) !== 0 ? "100755" : "100644"),
        () => null,
      );
      got[f] =
        text === null
          ? null
          : { text, mode: staged === onDisk || staged === null ? onDisk : `${staged}/${onDisk}` };
    }
    const diffs = diffSetup(want, got);
    // Files the pinned releases write besides the ones compared would be setup that isn't committed.
    const untracked = git(dir, ["status", "--porcelain", "--untracked-files=all"])
      .split("\n")
      .filter((l) => l.startsWith("A ") || l.startsWith("??"))
      .map((l) => l.slice(3))
      .filter((f) => !SETUP_FILES.includes(f) && !f.startsWith("docs/"));
    for (const f of untracked) diffs.push(`${f} (written by init, not committed)`);
    return { diffs, versions, ledger: diffs.length > 0 ? ledgerNote(versions, env) : null };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  let repo = root;
  if (args[0] === "--repo" && args.length === 2) repo = resolve(args[1]);
  else if (args.length > 0) {
    console.error("usage: node scripts/check-agent-setup.mjs [--repo <dir>]");
    process.exit(2);
  }
  try {
    const { diffs, versions, ledger } = await checkSetup({ repo });
    const ran = SETUP_TOOLS.map((t) => `${t.package}@${versions[t.pin]}`).join(" and ");
    if (diffs.length > 0) {
      console.error(
        `R9 failed: init of ${ran} does not reproduce the committed setup for:\n  ${diffs.join("\n  ")}\n${ledger}`,
      );
      process.exit(1);
    }
    console.log(
      `R9 OK: init of ${ran} reproduces ark's committed setup (${SETUP_FILES.length} files).`,
    );
  } catch (err) {
    if (err instanceof CheckError) {
      console.error(`R9 not checked: ${err.message}`);
      process.exit(2);
    }
    throw err;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(2);
  });
}
