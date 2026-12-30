// Refuses a changeset that names a package this repository can't release (ark-package/3.2).
//
// adr's and issues' code moved into the private package @nikovirtala/ark, so `main` releases
// neither of them until ark's first release (ark-package/6.3). Changesets alone doesn't say so: it
// ignores a changeset for an ignored or private package without a word, and stops with a stack
// trace for a package that isn't in the workspace. This check names the changeset, the
// package and the reason, and runs in `pnpm lint` (so on every pull request) and as the first step
// of release.yml (so a changeset that reaches `main` publishes nothing).
//
//   node scripts/check-changesets.mjs [--root <dir>]
//
// Exit codes: 0 every changeset names only releasable packages (or there is none), 1 one doesn't.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Why `main` can't release a package that isn't in the workspace, for the ones that were. */
const MOVED = Object.freeze({
  "@nikovirtala/adr":
    "adr's code is packages/ark/src/kinds/adr, part of the private package @nikovirtala/ark",
  "@nikovirtala/issues":
    "issues' code is packages/ark/src/kinds/issues, part of the private package @nikovirtala/ark",
});

/** The package names in a changeset's front matter (`"name": patch`), in order. */
export function namedPackages(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (match === null) return [];
  return match[1]
    .split(/\r?\n/)
    .map((line) => /^\s*["']?([^"':\s]+)["']?\s*:\s*\S+\s*$/.exec(line)?.[1])
    .filter((name) => name !== undefined);
}

/**
 * The problems of the changesets: `changesets` is `[{ file, text }]`, `packages` the workspace's
 * manifests by name, `ignore` the `ignore` list of the Changesets config.
 */
export function problemsOf({ changesets, packages, ignore = [] }) {
  const out = [];
  for (const { file, text } of changesets) {
    for (const name of namedPackages(text)) {
      const manifest = packages.get(name);
      let why = null;
      if (manifest === undefined) {
        why = `${name} isn't a package of this workspace${MOVED[name] === undefined ? "" : `: ${MOVED[name]}`}`;
      } else if (manifest.private === true) {
        why = `${name} is private`;
      } else {
        const deps = { ...manifest.dependencies, ...manifest.optionalDependencies };
        const privateDep = Object.keys(deps).find((d) => packages.get(d)?.private === true);
        if (privateDep !== undefined) {
          why = `${name} depends on the private package ${privateDep}, which isn't released`;
        } else if (ignore.includes(name)) {
          why = `${name} is in the "ignore" list of .changeset/config.json`;
        }
      }
      if (why !== null) {
        out.push(
          `${file} names ${name}, which main can't release: ${why}. Nothing is published from main for adr or issues until ark's first release (ark-package/6.3). A fix that 0.12.0 needs is brought to the owner. Take ${name} out of the changeset.`,
        );
      }
    }
  }
  return out;
}

/** The workspace's package manifests by name. */
export function readPackages(root) {
  const packages = new Map();
  const dir = join(root, "packages");
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const manifest = join(dir, entry.name, "package.json");
    if (!entry.isDirectory() || !existsSync(manifest)) continue;
    const json = JSON.parse(readFileSync(manifest, "utf8"));
    packages.set(json.name, json);
  }
  return packages;
}

/** The changesets in `root`'s .changeset folder (not its README). */
export function readChangesets(root) {
  const dir = join(root, ".changeset");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f.toLowerCase() !== "readme.md")
    .sort()
    .map((f) => ({ file: `.changeset/${f}`, text: readFileSync(join(dir, f), "utf8") }));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const root =
    args[0] === "--root" && args.length === 2
      ? resolve(args[1])
      : fileURLToPath(new URL("..", import.meta.url));
  const config = JSON.parse(readFileSync(join(root, ".changeset/config.json"), "utf8"));
  const problems = problemsOf({
    changesets: readChangesets(root),
    packages: readPackages(root),
    ignore: config.ignore ?? [],
  });
  for (const p of problems) console.error(`check-changesets: ${p}`);
  process.exit(problems.length === 0 ? 0 : 1);
}
