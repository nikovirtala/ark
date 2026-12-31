// The packed package, as a user gets it (ark-package/3.7): `pnpm pack` of @nikovirtala/ark, and
// `npm install <tarball>` in an empty directory outside the workspace. The comparison (`--packed`
// in main.mjs, sides.mjs) and the checks of scripts/test-packed.mjs run from that install.
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { promisify } from "node:util";
import { WORKSPACE_ROOT } from "./workspace.mjs";

const exec = promisify(execFile);

/** The package's name, and the bins a user gets from it. */
export const PACKAGE_NAME = "@nikovirtala/ark";
export const BINS = Object.freeze(["ark", "adr", "issues"]);

/** Whether `dir` (resolved) lies inside the workspace; an install there would find the workspace's node_modules. */
export function insideWorkspace(dir, root = WORKSPACE_ROOT) {
  const real = (p) => (existsSync(p) ? realpathSync(p) : p);
  const a = real(dir) + sep;
  const b = real(root) + sep;
  return a.startsWith(b);
}

/** Whether `path` names a tarball, rather than an install directory. */
export const isTarball = (path) => /\.(?:tgz|tar\.gz)$/.test(path);

/** Packs the workspace's package into the (new or empty) `dest`; the tarball's path. */
export async function packWorkspace(dest, { root = WORKSPACE_ROOT } = {}) {
  await mkdir(dest, { recursive: true });
  await exec("pnpm", ["--filter", PACKAGE_NAME, "pack", "--pack-destination", dest], {
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
  });
  const tarballs = (await readdir(dest)).filter((f) => f.endsWith(".tgz"));
  if (tarballs.length !== 1) {
    throw new Error(`pnpm pack left ${tarballs.length} tarballs in ${dest}, not one`);
  }
  return join(dest, tarballs[0]);
}

/**
 * The files of a tarball, as `tar` lists them: path (without the leading `package/`) and size in
 * bytes, and their sum, the unpacked size.
 */
export async function tarballFiles(tarball) {
  const { stdout } = await exec("tar", ["-tvzf", tarball], { maxBuffer: 64 * 1024 * 1024 });
  const files = [];
  for (const line of stdout.split("\n")) {
    // -rw-r--r-- user/group  1234 2026-12-31 10:05 package/dist/ark.js
    const m = /^-\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+package\/(.+)$/.exec(line);
    if (m !== null) files.push({ path: m[2], size: Number(m[1]) });
  }
  return { files, unpacked: files.reduce((s, f) => s + f.size, 0) };
}

/**
 * Installs `tarball` with npm in `dest`, an empty directory outside the workspace (made if it
 * isn't there): `npm init -y`, then `npm install --no-audit --no-fund`. Nothing but the tarball and
 * the registry is used, as for a user. Returns `dest`.
 */
export async function installTarball(tarball, dest, { root = WORKSPACE_ROOT } = {}) {
  if (insideWorkspace(dest, root)) {
    throw new Error(
      `${dest} is inside the workspace; the install would find the workspace's packages`,
    );
  }
  await mkdir(dest, { recursive: true });
  if ((await readdir(dest)).length > 0) throw new Error(`${dest} is not empty`);
  const env = { ...process.env, npm_config_update_notifier: "false" };
  await exec("npm", ["init", "-y"], { cwd: dest, env });
  await exec("npm", ["install", "--no-audit", "--no-fund", tarball], { cwd: dest, env });
  return dest;
}

/** Where an install (of a tarball) has the package. */
export const packageDirOf = (dir) => join(dir, "node_modules", ...PACKAGE_NAME.split("/"));

/**
 * The bins of an install, by name, as the files that `node_modules/.bin/<name>` leads to (the
 * links resolved, so that the package's `dist/` is two folders up). Throws for a missing bin.
 */
export function installedBins(dir) {
  const out = {};
  for (const name of BINS) {
    const link = join(dir, "node_modules", ".bin", name);
    if (!existsSync(link)) throw new Error(`${link} is missing: the install has no bin ${name}`);
    out[name] = realpathSync(link);
  }
  return out;
}

/** The version of the package installed in `dir`. */
export async function installedVersion(dir) {
  return JSON.parse(await readFile(join(packageDirOf(dir), "package.json"), "utf8")).version;
}

/**
 * Every place under `node_modules` of `dir`, at any depth, that is or holds a package named
 * `name`: a folder of that name below its scope, or a manifest that says so.
 */
export async function installedCopiesOf(dir, name) {
  const found = new Set();
  const entries = await readdir(join(dir, "node_modules"), {
    recursive: true,
    withFileTypes: true,
  });
  for (const e of entries) {
    const path = join(e.parentPath, e.name);
    if (path.endsWith(`${sep}node_modules${sep}${name.split("/").join(sep)}`)) found.add(path);
    if (e.name === "package.json" && e.isFile()) {
      const json = JSON.parse(await readFile(path, "utf8").catch(() => "{}"));
      if (json.name === name) found.add(e.parentPath);
    }
  }
  return [...found].sort();
}
