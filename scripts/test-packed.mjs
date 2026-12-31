// Packs @nikovirtala/ark, installs the tarball with npm in an empty directory outside the workspace
// and checks the package from there, as a user gets it (ark-package/3.7, ADR-0034):
//
//   1. the tarball holds the built bundles and their source maps and nothing under dist/types;
//   2. the install has no @nikovirtala/ledger anywhere (it is bundled), and the bins `ark`, `adr`
//      and `issues` are there and print their version;
//   3. a command that needs no MCP code (`adr --version`, `issues --version`, `ark --version`,
//      `ark help mcp`, `ark adr --version`, `ark issues --version`) loads no MCP SDK, no ajv and no
//      chunk with MCP code;
//   4. the tests of `ark mcp` (packages/ark/src/mcp, cli.mcp.test.ts) pass with the installed bins:
//      a repository with no kind, with both kinds (32, 28 and 27 tools, every refusal) and with
//      one, over stdio, in repositories outside the workspace.
//
// The comparison with 0.12.0 runs on the same install: `node scripts/parity/main.mjs --packed <dir>`.
//
//   node scripts/test-packed.mjs [--work <dir>] [--no-server]
//   node scripts/test-packed.mjs --install-only <dir>
//
// --install-only does 1 and 2 in <dir> and prints the install's directory on the last line, for the
// comparison's jobs. Needs `pnpm install && pnpm build`, and the npm registry for the install (the
// package's dependencies). Exit codes: 0 every check passed, 1 one failed.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  BINS,
  insideWorkspace,
  installedBins,
  installedCopiesOf,
  installedVersion,
  installTarball,
  packageDirOf,
  packWorkspace,
  tarballFiles,
} from "./parity/packed.mjs";
import { WORKSPACE_ROOT } from "./parity/workspace.mjs";

/** The files a tarball of the package may hold: the bundles, their maps, and what npm adds. */
const ALLOWED = [
  /^dist\/[^/]+\.js$/,
  /^dist\/[^/]+\.js\.map$/,
  /^package\.json$/,
  /^README\.md$/,
  /^LICENSE$/,
];
const REQUIRED = ["dist/ark.js", "dist/cli.js", "dist/issues-cli.js", "package.json"];

/** What is wrong with the files of a tarball (`[{ path, size }]`); an empty list is right. */
export function layoutProblems(files) {
  const out = [];
  const paths = files.map((f) => f.path);
  for (const p of paths.filter((p) => p.startsWith("dist/types/") || p === "dist/types")) {
    out.push(`the tarball holds ${p}: no export points to declarations (p04g0ggj)`);
  }
  for (const p of paths) {
    if (!p.startsWith("dist/types/") && !ALLOWED.some((re) => re.test(p)))
      out.push(
        `the tarball holds ${p}, which is neither a bundle, a source map nor a package file`,
      );
  }
  for (const p of REQUIRED) if (!paths.includes(p)) out.push(`the tarball lacks ${p}`);
  return out;
}

/** What is wrong with the install's manifest: a dependency on ledger would not resolve for a user. */
export function manifestProblems(manifest) {
  const out = [];
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    if (manifest[field]?.["@nikovirtala/ledger"] !== undefined)
      out.push(`the package lists @nikovirtala/ledger in ${field}; it is bundled`);
  }
  return out;
}

/**
 * Sources that are MCP code in a chunk's source map (the same list as
 * packages/ark/src/test-support/built-sources.ts, which the package's own tests read).
 */
export const MCP_SOURCE = [
  /(?:^|\/)ledger\/(?:src\/mcp\/|dist\/mcp\.js$)/,
  /(?:^|\/)src\/mcp\//,
  /(?:^|\/)kinds\/[^/]+\/mcp\//,
];
/** Modules of the MCP SDK and of ajv, which ledger's MCP code needs and no other command does. */
const MCP_MODULE = /\/node_modules\/(?:@modelcontextprotocol|ajv)\//;

/** What a command that needs no MCP code must not load: the problems found in what it loaded. */
export function loadedProblems(command, { urls, sources }) {
  const out = [];
  for (const u of urls.filter((u) => MCP_MODULE.test(u))) out.push(`${command} loaded ${u}`);
  for (const s of sources.filter((s) => MCP_SOURCE.some((re) => re.test(s))))
    out.push(`${command} loaded a chunk with ${s}`);
  return out;
}

// A module that records every URL a process resolves, and prints them when it exits.
const RECORDER = `data:text/javascript,${encodeURIComponent(`
import { registerHooks } from "node:module";
const urls = [];
registerHooks({
  resolve(specifier, context, nextResolve) {
    const r = nextResolve(specifier, context);
    urls.push(r.url);
    return r;
  },
});
process.on("exit", () => process.stderr.write("\\nRESOLVED " + JSON.stringify(urls) + "\\n"));
`)}`;

/** The URLs that `node <bin> <args>` resolved, and the sources of the chunks of the package among them. */
export function loadedBy(bin, args) {
  const r = spawnSync(process.execPath, ["--import", RECORDER, bin, ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${bin} ${args.join(" ")} exited ${r.status}: ${r.stderr}`);
  const urls = JSON.parse(r.stderr.split("\nRESOLVED ").at(-1) ?? "[]");
  const dist = join(bin, "..");
  const files = urls
    .filter((u) => u.startsWith("file:"))
    .map((u) => realpathSync(fileURLToPath(u)))
    .filter((f) => f.startsWith(dist) && f.endsWith(".js"));
  const sources = [...new Set(files)].flatMap((f) => {
    try {
      return JSON.parse(readFileSync(`${f}.map`, "utf8")).sources.map((s) => posix.normalize(s));
    } catch {
      return [];
    }
  });
  return { urls, sources, files: [...new Set(files)] };
}

const COMMANDS = [
  ["adr", ["--version"]],
  ["issues", ["--version"]],
  ["ark", ["--version"]],
  ["ark", ["help", "mcp"]],
  ["ark", ["adr", "--version"]],
  ["ark", ["issues", "--version"]],
];

/** `n` bytes as kB with one decimal. */
const kB = (n) => `${(n / 1000).toFixed(1)} kB`;

/** A step of the run: its name, then what it found wrong (a list of lines) or what it threw. */
async function step(name, run, failures) {
  process.stdout.write(`${name}\n`);
  try {
    const problems = await run();
    for (const p of problems ?? []) {
      failures.push(`${name}: ${p}`);
      console.log(`  FAIL ${p}`);
    }
    if ((problems ?? []).length === 0) console.log("  ok");
  } catch (e) {
    failures.push(`${name}: ${e instanceof Error ? e.message : e}`);
    console.log(`  FAIL ${e instanceof Error ? e.message : e}`);
  }
}

/** Steps 1 and 2: pack, and install in `dir`; returns what the later steps use. */
export async function packAndInstall(dir, failures) {
  const state = { tarball: null, install: join(dir, "install"), version: null, bins: null };
  await step(
    "pack @nikovirtala/ark and list the tarball",
    async () => {
      state.tarball = await packWorkspace(join(dir, "pack"));
      const { files, unpacked } = await tarballFiles(state.tarball);
      const packed = (await stat(state.tarball)).size;
      const types = files.filter((f) => f.path.startsWith("dist/types/")).length;
      console.log(
        `  ${state.tarball}\n  packed ${packed} B (${kB(packed)}), unpacked ${unpacked} B (${kB(unpacked)}), ${files.length} files, ${types} under dist/types`,
      );
      return layoutProblems(files);
    },
    failures,
  );
  if (state.tarball === null) return state;
  await step(
    "install the tarball with npm in an empty directory outside the workspace",
    async () => {
      await installTarball(state.tarball, state.install);
      state.version = await installedVersion(state.install);
      state.bins = installedBins(state.install);
      const manifest = JSON.parse(
        readFileSync(join(packageDirOf(state.install), "package.json"), "utf8"),
      );
      const copies = await installedCopiesOf(state.install, "@nikovirtala/ledger");
      console.log(`  ${state.install}, version ${state.version}`);
      console.log(
        `  @nikovirtala/ledger under node_modules: ${copies.length === 0 ? "none" : copies.join(", ")}`,
      );
      return [
        ...manifestProblems(manifest),
        ...copies.map((c) => `${c} exists: ledger must be bundled, not installed`),
      ];
    },
    failures,
  );
  if (state.bins === null) return state;
  await step(
    "run the bins ark, adr and issues",
    async () => {
      const out = [];
      for (const name of BINS) {
        const link = join(state.install, "node_modules", ".bin", name);
        const r = spawnSync(link, ["--version"], { encoding: "utf8" });
        console.log(`  node_modules/.bin/${name} --version: ${r.stdout.trim()} (exit ${r.status})`);
        if (r.status !== 0 || r.stdout.trim() !== state.version)
          out.push(
            `${name} --version printed ${JSON.stringify(r.stdout)}, exit ${r.status}; ${r.stderr}`,
          );
      }
      return out;
    },
    failures,
  );
  return state;
}

/** Step 3: the commands that need no MCP code load none. */
async function lazyLoading(state, failures) {
  await step(
    "load no MCP code for a command that needs none",
    async () => {
      const out = [];
      for (const [name, args] of COMMANDS) {
        const r = loadedBy(state.bins[name], args);
        const found = loadedProblems(`${name} ${args.join(" ")}`, r);
        console.log(
          `  ${name} ${args.join(" ")}: ${r.files.length} chunks, ${r.urls.filter((u) => MCP_MODULE.test(u)).length} MCP SDK or ajv modules, ${found.length} problems`,
        );
        out.push(...found);
      }
      return out;
    },
    failures,
  );
}

/** Step 4: the tests of `ark mcp` on the installed bins, in repositories under `tmp` (outside the workspace). */
async function serverTests(state, tmp, failures) {
  await step(
    "run the tests of ark mcp on the installed bins",
    async () => {
      await mkdir(tmp, { recursive: true });
      const r = spawnSync(
        "pnpm",
        ["--filter", "@nikovirtala/ark", "exec", "vitest", "run", "src/mcp", "src/cli.mcp.test.ts"],
        {
          cwd: WORKSPACE_ROOT,
          stdio: "inherit",
          env: {
            ...process.env,
            TMPDIR: tmp,
            PACKED_ARK_BIN: state.bins.ark,
            PACKED_ADR_BIN: state.bins.adr,
            PACKED_ISSUES_BIN: state.bins.issues,
          },
        },
      );
      return r.status === 0 ? [] : [`vitest exited ${r.status}`];
    },
    failures,
  );
}

async function main() {
  const { values } = parseArgs({
    options: {
      work: { type: "string" },
      "no-server": { type: "boolean", default: false },
      "install-only": { type: "string" },
    },
  });
  const failures = [];
  const base = values["install-only"] ?? values.work;
  const made = base === undefined;
  const dir = made
    ? await mkdtemp(join(process.env.RUNNER_TEMP ?? tmpdir(), "ark-packed-"))
    : resolve(base);
  if (insideWorkspace(dir)) {
    console.error(`test-packed: ${dir} is inside the workspace; use a directory outside it`);
    return 1;
  }
  try {
    const state = await packAndInstall(dir, failures);
    if (values["install-only"] === undefined && state.bins !== null) {
      await lazyLoading(state, failures);
      if (!values["no-server"]) await serverTests(state, join(dir, "tmp"), failures);
    }
    if (failures.length > 0) {
      console.log(`\ntest-packed: ${failures.length} failed`);
      for (const f of failures) console.log(`  ${f}`);
      return 1;
    }
    console.log("\ntest-packed: every check passed");
    if (values["install-only"] !== undefined) console.log(state.install);
    return 0;
  } finally {
    if (made && existsSync(dir)) await rm(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
