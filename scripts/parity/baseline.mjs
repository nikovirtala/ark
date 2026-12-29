// The published tools that the workspace build is compared with, and how they are installed.
// The version is the one constant that names the baseline; a second baseline (ark-package/7.1) is
// another entry of BASELINES, with the pins and the lockfile of its own.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

export const BASELINE_VERSION = "0.12.0";

/**
 * What is installed for each baseline: the tools at exactly that version, and what they depend on
 * that a range would let move. The lockfile (baseline-locks/<version>.json) fixes the rest, so a
 * release upstream can't change the baseline. `pins` are npm overrides: ledger is pinned to the
 * release that adr and issues 0.12.0 were published with (0.21.1, the workspace's own).
 */
export const BASELINES = Object.freeze({
  [BASELINE_VERSION]: Object.freeze({
    packages: Object.freeze({
      "@nikovirtala/adr": BASELINE_VERSION,
      "@nikovirtala/issues": BASELINE_VERSION,
    }),
    pins: Object.freeze({ "@nikovirtala/ledger": "0.21.1" }),
  }),
});

const LOCKS = fileURLToPath(new URL("./baseline-locks/", import.meta.url));
const lockPath = (version) => join(LOCKS, `${version}.json`);

/** Where installs live: $ARK_PARITY_CACHE, else a directory under the OS temp dir (never the repo). */
export function cacheDir(env = process.env) {
  return env.ARK_PARITY_CACHE ?? join(tmpdir(), "ark-parity");
}

/**
 * npm gets a clean environment, so a parent `pnpm run` can't point it at the workspace, and a
 * temporary directory inside the staging directory, so what it leaves there goes with it.
 */
function npmEnv(env, staging) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (!k.toLowerCase().startsWith("npm_") && v !== undefined) out[k] = v;
  }
  const tmp = join(staging, ".tmp");
  return { ...out, TMPDIR: tmp, TMP: tmp, TEMP: tmp };
}

const manifest = ({ packages, pins }) =>
  JSON.stringify(
    { name: "ark-parity-baseline", private: true, dependencies: packages, overrides: pins },
    null,
    2,
  );

/** The words of npm's own failure, which is what a person needs to read. */
function reasonOf(e) {
  const lines = `${e.stderr ?? ""}${e.stdout ?? ""}`
    .split("\n")
    .filter((l) => l.trim() !== "" && !/complete log of this run|debug-0\.log/.test(l));
  return lines.length === 0 ? String(e.message) : lines.slice(0, 6).join("\n");
}

/**
 * npm keeps its usual retries (two, backing off up to a minute), so a short outage of the registry
 * doesn't fail a run; `ARK_PARITY_NPM_RETRIES` lowers them, for the test that wants a quick answer.
 */
const npmFlags = (env) => [
  "--ignore-scripts",
  "--no-audit",
  "--no-fund",
  ...(env.ARK_PARITY_NPM_RETRIES === undefined
    ? []
    : [
        `--fetch-retries=${env.ARK_PARITY_NPM_RETRIES}`,
        "--fetch-retry-mintimeout=1000",
        "--fetch-retry-maxtimeout=2000",
      ]),
];

/** An npm run in a scratch directory that is gone afterwards, whatever happens. */
async function withStaging(dir, f) {
  await mkdir(dir, { recursive: true });
  const staging = join(dir, `staging-${process.pid}-${Date.now()}`);
  await mkdir(join(staging, ".tmp"), { recursive: true });
  try {
    return await f(staging);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** npm's flags from ARK_PARITY_REGISTRY (a mirror) and ARK_PARITY_NPM_CACHE (npm's own cache). */
const registry = (env) => [
  ...(env.ARK_PARITY_NPM_CACHE === undefined ? [] : [`--cache=${env.ARK_PARITY_NPM_CACHE}`]),
  ...registryFlag(env),
];
const registryFlag = (env) =>
  env.ARK_PARITY_REGISTRY === undefined ? [] : [`--registry=${env.ARK_PARITY_REGISTRY}`];

/**
 * Installs the baseline outside the workspace, with `npm ci` from its lockfile, and returns the
 * path of each tool's CLI script. An install that already matches is reused.
 */
export async function installBaseline({
  dir = cacheDir(),
  version = BASELINE_VERSION,
  env = process.env,
} = {}) {
  const spec = BASELINES[version];
  if (spec === undefined)
    throw new Error(
      `no baseline ${version}; BASELINES in baseline.mjs has ${Object.keys(BASELINES).join(", ")}`,
    );
  const lock = await readFile(lockPath(version), "utf8").catch(() => {
    throw new Error(
      `no lockfile for baseline ${version}; make it with: node scripts/parity/main.mjs --lock-baseline`,
    );
  });
  const stamp = `${manifest(spec)}\n${lock}`;
  // One directory per manifest and lockfile, which is never replaced once it is complete: runs in
  // parallel (the test files, the shards on one machine) can use it while another installs.
  const key = createHash("sha256").update(stamp).digest("hex").slice(0, 12);
  const target = join(dir, `baseline-${version}-${key}`);
  const current = await readFile(join(target, "parity-manifest.txt"), "utf8").catch(() => null);
  if (current !== stamp) {
    await withStaging(dir, async (staging) => {
      await writeFile(join(staging, "package.json"), manifest(spec));
      await writeFile(join(staging, "package-lock.json"), lock);
      try {
        await run("npm", ["ci", ...npmFlags(env), ...registry(env), "--loglevel=error"], {
          cwd: staging,
          env: npmEnv(env, staging),
        });
      } catch (e) {
        throw new Error(
          `can't install the baseline (@nikovirtala/adr and issues ${version}) from npm:\n${reasonOf(e)}\n` +
            "It needs the npm registry the first time; set ARK_PARITY_CACHE to a directory that has it, or ARK_PARITY_REGISTRY to a mirror.",
        );
      }
      await writeFile(join(staging, "parity-manifest.txt"), stamp);
      await rm(join(staging, ".tmp"), { recursive: true, force: true });
      await rename(staging, target).catch((e) => {
        // A parallel install won the rename; keep theirs.
        if (e.code !== "ENOTEMPTY" && e.code !== "EEXIST") throw e;
      });
    });
  }
  const scripts = {};
  for (const [name, expected] of Object.entries(spec.packages)) {
    const root = join(target, "node_modules", name);
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    if (pkg.version !== expected) throw new Error(`${name} is ${pkg.version}, not ${expected}`);
    const tool = name.split("/")[1];
    scripts[tool] = join(root, typeof pkg.bin === "string" ? pkg.bin : pkg.bin[tool]);
  }
  const ledger = JSON.parse(
    await readFile(join(target, "node_modules/@nikovirtala/ledger/package.json"), "utf8"),
  ).version;
  return {
    dir: target,
    version,
    scripts,
    versions: {
      adr: spec.packages["@nikovirtala/adr"],
      issues: spec.packages["@nikovirtala/issues"],
      ledger,
    },
  };
}

/** Writes the lockfile of a baseline from the registry. Run when BASELINES changes. */
export async function lockBaseline({
  dir = cacheDir(),
  version = BASELINE_VERSION,
  env = process.env,
} = {}) {
  const spec = BASELINES[version];
  await withStaging(dir, async (staging) => {
    await writeFile(join(staging, "package.json"), manifest(spec));
    try {
      await run(
        "npm",
        ["install", "--package-lock-only", ...npmFlags(env), ...registry(env), "--loglevel=error"],
        { cwd: staging, env: npmEnv(env, staging) },
      );
    } catch (e) {
      throw new Error(`can't lock the baseline from npm:\n${reasonOf(e)}`);
    }
    await mkdir(LOCKS, { recursive: true });
    await copyFile(join(staging, "package-lock.json"), lockPath(version));
  });
  return lockPath(version);
}
