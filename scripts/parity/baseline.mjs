// The published tools that the workspace build is compared with, and how they are installed.
// The version is the one constant that names the baseline (ark-package/7.1 adds a second one).
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const BASELINE_VERSION = "0.12.0";

/**
 * What is installed for the baseline: both tools at exactly BASELINE_VERSION. Their shared library
 * is pinned too, to the release that adr and issues 0.12.0 were published with (0.21.1, the
 * workspace's own), since its range (^0.21.0) would otherwise let a later patch change the baseline.
 */
export const BASELINE_PACKAGES = Object.freeze({
  "@nikovirtala/adr": BASELINE_VERSION,
  "@nikovirtala/issues": BASELINE_VERSION,
});
export const BASELINE_PINS = Object.freeze({ "@nikovirtala/ledger": "0.21.1" });

/** Where installs live: $ARK_PARITY_CACHE, else a directory under the OS temp dir (never the repo). */
export function cacheDir(env = process.env) {
  return env.ARK_PARITY_CACHE ?? join(tmpdir(), "ark-parity");
}

/**
 * Installs the baseline outside the workspace, with npm, from the registry, and returns the path of
 * each tool's CLI script. An install that already matches is reused. Scripts of dependencies are
 * not run.
 */
export async function installBaseline({ dir = cacheDir(), packages = BASELINE_PACKAGES } = {}) {
  const target = join(dir, `baseline-${Object.values(packages)[0]}`);
  const manifest = JSON.stringify(
    {
      name: "ark-parity-baseline",
      private: true,
      dependencies: packages,
      overrides: BASELINE_PINS,
    },
    null,
    2,
  );
  const stamp = join(target, "parity-manifest.json");
  const current = await readFile(stamp, "utf8").catch(() => null);
  if (current !== manifest) {
    await mkdir(dir, { recursive: true });
    const staging = join(dir, `staging-${process.pid}-${Date.now()}`);
    await mkdir(staging, { recursive: true });
    await writeFile(join(staging, "package.json"), manifest);
    await run(
      "npm",
      ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", "--silent"],
      { cwd: staging, env: npmEnv() },
    );
    await writeFile(join(staging, "parity-manifest.json"), manifest);
    await rm(target, { recursive: true, force: true });
    await rename(staging, target).catch(async (e) => {
      // A parallel install won the rename; keep theirs.
      await rm(staging, { recursive: true, force: true });
      if (e.code !== "ENOTEMPTY" && e.code !== "EEXIST") throw e;
    });
  }
  const scripts = {};
  for (const [name, version] of Object.entries(packages)) {
    const root = join(target, "node_modules", name);
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    if (pkg.version !== version) throw new Error(`${name} is ${pkg.version}, not ${version}`);
    const tool = name.split("/")[1];
    scripts[tool] = join(root, typeof pkg.bin === "string" ? pkg.bin : pkg.bin[tool]);
  }
  return { dir: target, version: Object.values(packages)[0], scripts };
}

/** npm gets a clean environment, so a parent `pnpm run` can't point it at the workspace. */
function npmEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.toLowerCase().startsWith("npm_") && v !== undefined) env[k] = v;
  }
  return env;
}
