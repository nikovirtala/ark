// A copy of a build in a temporary directory, for tests that change it on purpose: the packages'
// manifests and dist/ under node_modules/@nikovirtala. Changing the copy never touches what it was
// copied from.
import { execFile } from "node:child_process";
import { cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { withChecker } from "./sides.mjs";
import { PACKAGE_DIRS, WORKSPACE_ROOT, workspacePath } from "./workspace.mjs";

const run = promisify(execFile);
const PACKAGES = ["ledger", "adr", "issues"];
/** The folder under node_modules/@nikovirtala that holds each tool in an npm install. */
const INSTALLED = Object.freeze({ ledger: "ledger", adr: "adr", issues: "issues" });
/** The same in a copy of the workspace build, where adr's code is in the package `@nikovirtala/ark`. */
const WORKSPACE_COPY = Object.freeze({ ledger: "ledger", adr: "ark", issues: "issues" });

/** What can be done to a copy whose packages are under `scope` (…/node_modules/@nikovirtala). */
function copyOf(dest, scope, folders) {
  const version = async (name) =>
    JSON.parse(await readFile(join(scope, folders[name], "package.json"), "utf8")).version;
  return {
    dir: dest,
    /** A Side that runs the copy. */
    async side(name) {
      return withChecker({
        name,
        commands: {
          adr: [process.execPath, join(scope, folders.adr, "dist/cli.js")],
          issues: [process.execPath, join(scope, folders.issues, "dist/cli.js")],
        },
        versions: {
          adr: await version("adr"),
          issues: await version("issues"),
          ledger: await version("ledger"),
        },
      });
    },
    /**
     * Replaces `from` by `to` in the built files of the packages (their names carry a content hash,
     * so they are searched); the text must occur exactly once in all of them, or with `every` any
     * number of times. `pkg` names one package, or is "*" for all three.
     */
    async change(pkg, from, to, { every = false } = {}) {
      const hits = [];
      for (const name of pkg === "*" ? PACKAGES : [pkg]) {
        const dir = join(scope, folders[name], "dist");
        for (const file of await readdir(dir)) {
          if (!file.endsWith(".js")) continue;
          const text = await readFile(join(dir, file), "utf8");
          if (text.includes(from))
            hits.push({ path: join(dir, file), text, count: text.split(from).length - 1 });
        }
      }
      const count = hits.reduce((s, h) => s + h.count, 0);
      if (count === 0 || (!every && count !== 1)) {
        throw new Error(
          `${pkg}: expected ${every ? "some" : "one"} occurrence of ${JSON.stringify(from)} in its built code, found ${count}. A test of changed builds looks for this text; if the code has changed or moved (ark-package/3.2 to 3.4 move it), change the text in the test, so that it again breaks what its name says`,
        );
      }
      for (const h of hits)
        await writeFile(
          h.path,
          h.text.replaceAll(from, () => to),
        );
    },
    /** Adds code to the start of a package's cli.js (after its shebang line). */
    async inject(pkg, code) {
      const path = join(scope, folders[pkg], "dist/cli.js");
      const text = await readFile(path, "utf8");
      const cut = text.startsWith("#!") ? text.indexOf("\n") + 1 : 0;
      await writeFile(path, `${text.slice(0, cut)}${code}\n${text.slice(cut)}`);
    },
    /** Sets the version in a package's manifest, which its CLI prints and writes. */
    async setVersion(pkg, v) {
      const path = join(scope, folders[pkg], "package.json");
      const manifest = JSON.parse(await readFile(path, "utf8"));
      manifest.version = v;
      await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
    },
  };
}

/** Copies the workspace build: each package's manifest and dist/, its dependencies linked. */
export async function copyBuild(dest, { root = WORKSPACE_ROOT } = {}) {
  const scope = join(dest, "node_modules", "@nikovirtala");
  for (const name of PACKAGES) {
    const from = workspacePath(PACKAGE_DIRS[name], { root, what: `package directory of ${name}` });
    const to = join(scope, WORKSPACE_COPY[name]);
    await mkdir(to, { recursive: true });
    await cp(join(from, "dist"), join(to, "dist"), { recursive: true });
    await cp(join(from, "package.json"), join(to, "package.json"));
    // The package's third-party dependencies (yaml, ajv, the MCP SDK...) come from the workspace;
    // the @nikovirtala packages must resolve to the copies, so they are left out.
    await mkdir(join(to, "node_modules"), { recursive: true });
    for (const entry of await readdir(join(from, "node_modules")).catch(() => [])) {
      if (entry !== "@nikovirtala")
        await symlink(join(from, "node_modules", entry), join(to, "node_modules", entry));
    }
  }
  return copyOf(dest, scope, WORKSPACE_COPY);
}

/** Copies an npm install (the baseline's directory, which holds node_modules/) as it is. */
export async function copyInstall(from, dest) {
  await mkdir(dest, { recursive: true });
  await run("cp", ["-a", join(from, "node_modules"), join(dest, "node_modules")]);
  return copyOf(dest, join(dest, "node_modules", "@nikovirtala"), INSTALLED);
}
