// A copy of a build in a temporary directory, for tests that change it on purpose: the packages'
// manifests and dist/ under node_modules/@nikovirtala. Changing the copy never touches what it was
// copied from.
//
// In a copy of the workspace build, ledger is bundled into the chunks of @nikovirtala/ark
// (ark-package/3.7) and the copy has no package `ledger`: `change("ledger", …)` changes the text
// where the bundle holds it, in whichever chunk. In a copy of the 0.12.0 install, ledger is a
// package of its own, and `change("ledger", …)` changes that package's dist.
import { execFile } from "node:child_process";
import { cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { withChecker, workspaceCommands } from "./sides.mjs";
import { CLI_FILES, PACKAGE_DIRS, WORKSPACE_ROOT, workspacePath } from "./workspace.mjs";

const run = promisify(execFile);
const PACKAGES = ["ledger", "adr", "issues"];
/** The folder under node_modules/@nikovirtala that holds each tool in an npm install. */
const INSTALLED = Object.freeze({ ledger: "ledger", adr: "adr", issues: "issues" });
/** The same in a copy of the workspace build, where adr's and issues' code, and ledger's, is in the package `@nikovirtala/ark`. */
const WORKSPACE_COPY = Object.freeze({ ledger: "ark", adr: "ark", issues: "ark" });
/** Each tool's CLI in an npm install, and in a copy of the workspace build. */
const INSTALLED_CLI = Object.freeze({
  ledger: "dist/cli.js",
  adr: "dist/cli.js",
  issues: "dist/cli.js",
});
const WORKSPACE_CLI = Object.freeze({ ...CLI_FILES });
/**
 * The built entries of the tools that share a package, in a copy of the workspace build. `ark.js`
 * is in neither list: it loads both tools' CLIs by `import()`, so listing it would give each tool
 * the other's files. It holds no tool code, only the dispatch. The entries of `adr` and `issues`
 * import their own kind's command line, and reach the list of kinds (`src/kinds.ts`) too, for
 * `hooks install`, which acts on every log: `filesOfTool` doesn't follow that list's imports.
 */
const ENTRIES = Object.freeze({
  adr: ["cli.js"],
  issues: ["issues-cli.js"],
});

/** The files a built file loads from the same folder, by `from "./x.js"` or `import("./x.js")`. */
const LOADS = /(?:\bfrom\s*|\bimport\s*\(\s*)["']\.\/([^"']+\.js)["']/g;

/** The source of the list of kinds, which loads every kind by `import()` (a chunk's source map names it). */
const KIND_LIST = /(?:^|\/)src\/kinds\.ts$/;

/** Whether the built `file` of `dir` holds the list of kinds, by its source map. */
async function holdsKindList(dir, file) {
  const map = await readFile(join(dir, `${file}.map`), "utf8").catch(() => null);
  if (map === null) return false;
  return (JSON.parse(map).sources ?? []).some((s) => KIND_LIST.test(s));
}

/**
 * The built files of a tool that shares a folder with another (adr and issues in the package
 * `@nikovirtala/ark`): what its entries load, directly or through chunks, without what the other
 * tool's own entries load. issues loads adr's kind, and that chunk is adr's, as the package of
 * adr was before the move; a text of it is a text of adr's code.
 */
async function filesOfTool(dir, name) {
  const reach = async (entries) => {
    const seen = new Set();
    const todo = [...entries];
    while (todo.length > 0) {
      const file = todo.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      if (await holdsKindList(dir, file)) continue;
      const text = await readFile(join(dir, file), "utf8");
      for (const m of text.matchAll(LOADS)) todo.push(m[1]);
    }
    return seen;
  };
  const own = await reach(ENTRIES[name]);
  if (name === "adr") return [...own];
  const adr = await reach(ENTRIES.adr);
  return [...own].filter((f) => !adr.has(f));
}

/**
 * What can be done to a copy whose packages are under `scope` (…/node_modules/@nikovirtala).
 * `ledgerVersion` is set for a copy that bundles ledger: it has no package of ledger's to read it from.
 */
function copyOf(dest, scope, folders, clis, { ledgerVersion } = {}) {
  const bundled = ledgerVersion !== undefined;
  const version = async (name) =>
    name === "ledger" && bundled
      ? ledgerVersion
      : JSON.parse(await readFile(join(scope, folders[name], "package.json"), "utf8")).version;
  return {
    dir: dest,
    /** A Side that runs the copy; `via: "ark"` runs `ark adr` and `ark issues` (a workspace copy only). */
    async side(name, { via = "direct" } = {}) {
      const script = (tool) => join(scope, folders[tool === "ark" ? "adr" : tool], clis[tool]);
      // A copy of the workspace build has `ark`, which its git hooks and merge drivers run.
      const ark = clis.ark === undefined ? {} : { ark: [process.execPath, script("ark")] };
      return withChecker({
        name,
        commands: workspaceCommands(via, script),
        ...ark,
        versions: {
          adr: await version("adr"),
          issues: await version("issues"),
          ...(clis.ark === undefined ? {} : { ark: await version("adr") }),
          ledger: await version("ledger"),
        },
      });
    },
    /**
     * Replaces `from` by `to` in the built files of the packages (their names carry a content hash,
     * so they are searched); the text must occur exactly once in all of them, or with `every` any
     * number of times. `pkg` names one package, or is "*" for all three. In a copy that bundles
     * ledger, "ledger" is the whole of ark's dist: its code is in chunks that adr's and issues'
     * entries share, so no tool owns a text of it, and the text must occur once in all of them.
     */
    async change(pkg, from, to, { every = false } = {}) {
      const hits = [];
      const seen = new Set();
      for (const name of pkg === "*" ? PACKAGES : [pkg]) {
        const dir = join(scope, folders[name], "dist");
        // Tools that share a package each have their own files (see filesOfTool); bundled ledger has no tool's.
        const shared = folders.adr === folders.issues && name !== "ledger";
        const files = shared ? await filesOfTool(dir, name) : await readdir(dir);
        for (const file of files) {
          if (!file.endsWith(".js") || seen.has(join(dir, file))) continue;
          seen.add(join(dir, file));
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
      const path = join(scope, folders[pkg], clis[pkg]);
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

/**
 * Copies the workspace build: the manifest and dist/ of the package `@nikovirtala/ark`, its
 * dependencies linked. ledger is bundled into it, so the copy has no ledger of its own.
 */
export async function copyBuild(dest, { root = WORKSPACE_ROOT } = {}) {
  const scope = join(dest, "node_modules", "@nikovirtala");
  const from = workspacePath(PACKAGE_DIRS.adr, { root, what: "package directory of ark" });
  const to = join(scope, WORKSPACE_COPY.adr);
  await mkdir(to, { recursive: true });
  await cp(join(from, "dist"), join(to, "dist"), { recursive: true });
  await cp(join(from, "package.json"), join(to, "package.json"));
  // The package's third-party dependencies (yaml, ajv, the MCP SDK...) come from the workspace;
  // the @nikovirtala packages must resolve to the copies, so they are left out (ledger is only a
  // devDependency there).
  await mkdir(join(to, "node_modules"), { recursive: true });
  for (const entry of await readdir(join(from, "node_modules")).catch(() => [])) {
    if (entry !== "@nikovirtala")
      await symlink(join(from, "node_modules", entry), join(to, "node_modules", entry));
  }
  const ledger = workspacePath(PACKAGE_DIRS.ledger, { root, what: "package directory of ledger" });
  const ledgerVersion = JSON.parse(await readFile(join(ledger, "package.json"), "utf8")).version;
  return copyOf(dest, scope, WORKSPACE_COPY, WORKSPACE_CLI, { ledgerVersion });
}

/** Copies an npm install (the baseline's directory, which holds node_modules/) as it is. */
export async function copyInstall(from, dest) {
  await mkdir(dest, { recursive: true });
  await run("cp", ["-a", join(from, "node_modules"), join(dest, "node_modules")]);
  return copyOf(dest, join(dest, "node_modules", "@nikovirtala"), INSTALLED, INSTALLED_CLI);
}
