import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { MCP_SOURCE, mcpSources, sourcesOf } from "./test-support/built-sources.js";

// One test holds ADR-0036 and ARK-20 for every directory under src/kinds, whatever its name: a kind
// is a directory, and a new one is covered the moment it exists. The rules, for the files of one
// kind (paths below are relative to the kind's folder):
//
//  a. kind.ts and kind/** (not tests) import only @nikovirtala/ledger and ./kind/**, and what
//     kind.ts reaches through its imports is no other kind, no CLI, no MCP and no test code;
//  b. only cli.ts and cli/** import @nikovirtala/ledger/cli or ./cli/**;
//  c. only tests and test-support/** import @nikovirtala/ledger/testing or ./test-support/**;
//  d. only mcp/**, tests and test-support/** import @nikovirtala/ledger/mcp or the MCP SDK, and only
//     cli/mcp.ts, tests and test-support/** import ./mcp/**, so only `<kind> mcp` loads MCP code;
//  e. no file but a test or test-support/** imports another kind, a path outside its own kind's
//     folder or a package of ark (`@nikovirtala/ark`, `/adr`, `/issues`), except the pairs in
//     ALLOWED_CROSS_KIND. Relative specifiers are resolved against the folder they are in, so
//     a specifier that climbs out of the kind's folder and comes back in (through kinds/adr or
//     through src/kinds/adr) is the other kind, as the one that goes sideways to ../adr.
//
// And of the built package: f. the CLIs load no MCP code, adr's none of issues' and issues' none of
// adr's CLI code; g. the package exports only ./package.json.
//
// Code beside the kinds (src/cli.ts, src/cli/, src/kinds.ts, src/kinds-present.ts and src/mcp/) is
// outside every kind: a kind may not import it (rule e), and these rules don't read it.

/**
 * The imports between kinds that are still allowed, by the file that imports and the file it
 * imports (paths below src). issues' link-kinds.ts names adr's kind until the package has its own
 * list of kinds (`src/kinds.ts`, which the kinds themselves may not import, so the entry stays until
 * issue 18283mdp reads the links from it).
 */
export const ALLOWED_CROSS_KIND: readonly { readonly from: string; readonly to: string }[] = [
  { from: "kinds/issues/link-kinds.ts", to: "kinds/adr/kind.ts" },
];

// A string, or a call with a template that has no `${}` (what one with it names is not known here).
const SPECIFIER =
  /\b(?:from|import|require)\s*\(?\s*(["'])([^"']+)\1|\b(?:import|require)\s*\(\s*`([^`$]+)`/g;
const SOURCE = /\.(?:ts|mts|cts|tsx|js|mjs|cjs)$/;
const stem = (local: string) => local.replace(SOURCE, "");
const ARK_PACKAGE = /^@nikovirtala\/(?:ark|adr|issues)(?:\/|$)/;

const isTest = (local: string) => /\.test\.(?:ts|mts|cts|tsx|js|mjs|cjs)$/.test(local);
const isKindFile = (local: string) => stem(local) === "kind" || local.startsWith("kind/");
const isCliFile = (local: string) => stem(local) === "cli" || local.startsWith("cli/");
const isTestSupport = (local: string) => local.startsWith("test-support/");
const isMcpFile = (local: string) => local.startsWith("mcp/");
const isMcpPackage = (spec: string) =>
  spec === "@nikovirtala/ledger/mcp" || /^@modelcontextprotocol\/sdk(?:\/|$)/.test(spec);

/** Where an import leads: a package as given, or a file below `src` (`kind` is `null` outside kinds). */
type Target =
  | { readonly spec: string; readonly pkg: true }
  | {
      readonly spec: string;
      readonly pkg: false;
      /** The path below src, or beginning with `../` when it leaves src. */
      readonly path: string;
      readonly kind: string | null;
      /** The path below the kind's folder, `null` outside every kind. */
      readonly local: string | null;
    };

/** The `.ts` file that a relative specifier names (`./x.js` is `./x.ts`). */
const sourceOf = (path: string) =>
  path
    .replace(/\.js$/, ".ts")
    .replace(/\.mjs$/, ".mts")
    .replace(/\.cjs$/, ".cts");

/**
 * What `spec`, written in `file` (a path below `src`), leads to. Relative specifiers are resolved
 * against the folder `file` is in, so a path that climbs out and back in names what it reaches.
 */
function targetOf(root: string, file: string, spec: string): Target {
  if (!spec.startsWith(".")) return { spec, pkg: true };
  const abs = posix.resolve(root, posix.dirname(file), spec);
  const path = sourceOf(posix.relative(root, abs));
  const m = /^kinds\/([^/]+)\/(.+)$/.exec(path);
  return { spec, pkg: false, path, kind: m?.[1] ?? null, local: m?.[2] ?? null };
}

/** The import targets of every file of `files` (path below src → text). */
function importsOf(root: string, files: ReadonlyMap<string, string>): Map<string, Target[]> {
  const out = new Map<string, Target[]>();
  for (const [file, text] of files) {
    out.set(
      file,
      [...text.matchAll(SPECIFIER)].map((m) => targetOf(root, file, m[2] ?? m[3] ?? "")),
    );
  }
  return out;
}

/** The directories under `<src>/kinds`: the kinds, found and not listed. */
export function discoverKinds(srcDir: string): string[] {
  return readdirSync(join(srcDir, "kinds"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

/** Every source file (`.ts`, `.mts`, `.cts`, `.tsx`, `.js`, `.mjs`, `.cjs`) under `<src>/kinds`, by its path below src, with its text. */
export function readKinds(srcDir: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(join(srcDir, "kinds"), {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !SOURCE.test(entry.name)) continue;
    const path = relative(srcDir, join(entry.parentPath, entry.name)).split("\\").join("/");
    files.set(path, readFileSync(join(srcDir, path), "utf8"));
  }
  return files;
}

/** What `start` (a file below src) reaches through relative imports, and the packages it names. */
function reach(
  root: string,
  files: ReadonlyMap<string, string>,
  start: string,
): { files: Set<string>; packages: Set<string> } {
  const graph = importsOf(root, files);
  const seen = new Set<string>();
  const packages = new Set<string>();
  const todo = [start];
  while (todo.length > 0) {
    const file = todo.pop() ?? "";
    if (seen.has(file)) continue;
    seen.add(file);
    for (const t of graph.get(file) ?? []) {
      if (t.pkg) packages.add(t.spec);
      else todo.push(t.path);
    }
  }
  return { files: seen, packages };
}

/**
 * The rules above over the kinds below `<root>/kinds`, for the files of `files` (path below src →
 * text): one line for each import that breaks one, naming the file and the rule.
 */
export function violations(
  root: string,
  files: ReadonlyMap<string, string>,
  kinds: readonly string[],
  allowed: typeof ALLOWED_CROSS_KIND = ALLOWED_CROSS_KIND,
): string[] {
  const out: string[] = [];
  const graph = importsOf(root, files);
  for (const k of kinds) {
    if (!files.has(`kinds/${k}/kind.ts`)) out.push(`kinds/${k}: a kind has a kind.ts`);
  }
  for (const [file, targets] of graph) {
    const m = /^kinds\/([^/]+)\/(.+)$/.exec(file);
    const kind = m?.[1];
    const local = m?.[2];
    if (kind === undefined || local === undefined || !kinds.includes(kind)) continue;
    const testing = isTest(local) || isTestSupport(local);
    for (const t of targets) {
      const say = (why: string) => out.push(`${file}: ${why}, not ${t.spec}`);
      // What the target is, in the file's own kind: its path there, or null for another place.
      const same = !t.pkg && t.kind === kind ? t.local : null;
      // The target's own path below its kind's folder (the other kind's too).
      const own = t.pkg ? null : t.local;

      // a. the kind module
      if (isKindFile(local) && !isTest(local)) {
        const ok = t.pkg ? t.spec === "@nikovirtala/ledger" : same?.startsWith("kind/") === true;
        if (!ok) say("the kind module may import only @nikovirtala/ledger and ./kind/**");
      }
      // b. CLI code
      const cli = t.pkg ? t.spec === "@nikovirtala/ledger/cli" : own !== null && isCliFile(own);
      if (cli && !isCliFile(local)) say("only cli.ts and cli/** may import CLI code");
      // c. test code
      const test = t.pkg
        ? t.spec === "@nikovirtala/ledger/testing"
        : own !== null && isTestSupport(own);
      if (test && !testing) say("only tests and test-support/** may import test code");
      if (!t.pkg && own !== null && isTest(own) && !testing)
        say("only tests may import a test file");
      // d. MCP code
      if (t.pkg && isMcpPackage(t.spec) && !isMcpFile(local) && !testing)
        say("only mcp/** may import the MCP packages");
      const mcp = !t.pkg && own !== null && isMcpFile(own);
      if (mcp && !isMcpFile(local) && stem(local) !== "cli/mcp" && !testing)
        say("only cli/mcp.ts may import mcp/**");
      // e. the other kinds, and everything outside the kind
      if (testing) continue;
      if (t.pkg) {
        if (ARK_PACKAGE.test(t.spec)) say("a kind may not import the ark package by name");
      } else if (t.kind !== kind) {
        const ok = allowed.some((a) => a.from === file && a.to === t.path);
        if (!ok) {
          say(
            t.kind === null
              ? `a kind may not import ${t.path}, which is outside every kind`
              : `a kind may not import ${t.path}, which is the kind ${t.kind}`,
          );
        }
      }
    }
  }

  // a. what kind.ts reaches: no other kind, no CLI, no MCP, no test code, nothing outside kind/**
  for (const k of kinds) {
    const start = `kinds/${k}/kind.ts`;
    if (!files.has(start)) continue;
    const { files: reached, packages } = reach(root, files, start);
    for (const f of reached) {
      const local = f.startsWith(`kinds/${k}/`) ? f.slice(`kinds/${k}/`.length) : null;
      if (local === null) out.push(`${start} reaches ${f}, outside the kind ${k}`);
      else if (!isKindFile(local))
        out.push(`${start} reaches ${f}, which is not kind.ts or kind/**`);
    }
    for (const spec of packages) {
      if (spec !== "@nikovirtala/ledger") out.push(`${start} reaches the package ${spec}`);
    }
  }
  return out;
}

/** The imports of non-test files of one kind that lead into another: `file → file` below src. */
export function crossKindImports(
  root: string,
  files: ReadonlyMap<string, string>,
): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const [file, targets] of importsOf(root, files)) {
    const m = /^kinds\/([^/]+)\/(.+)$/.exec(file);
    if (m?.[2] === undefined || isTest(m[2]) || isTestSupport(m[2])) continue;
    for (const t of targets) {
      if (!t.pkg && t.kind !== null && t.kind !== m[1]) out.push({ from: file, to: t.path });
    }
  }
  return out;
}

/** A parent folder in a specifier; the literal ../ would be read as a file that the tests read. */
const UP = "..";

const SRC = fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "");
const PACKAGE = dirname(SRC);

describe("every kind under src/kinds", () => {
  const kinds = discoverKinds(SRC);
  const files = readKinds(SRC);

  it("is found by looking at the folder", () => {
    expect(kinds).toEqual(expect.arrayContaining(["adr", "issues"]));
    // A scan that read nothing must not pass.
    for (const k of kinds) {
      expect([...files.keys()].filter((f) => f.startsWith(`kinds/${k}/`)).length).toBeGreaterThan(
        10,
      );
    }
  });

  it("keeps the rules of ADR-0036 and ARK-20 (a to e)", () => {
    expect(violations(SRC, files, kinds)).toEqual([]);
  });

  it("imports neither refs.ts nor shared/** from a file that isn't a test", () => {
    const reached = [...importsOf(SRC, files)].flatMap(([file, targets]) =>
      targets.flatMap((t) =>
        !t.pkg && (t.path === "refs.ts" || t.path.startsWith("shared/"))
          ? [`${file} imports ${t.path}`]
          : [],
      ),
    );
    expect(
      reached.filter((r) => !isTest(r.split(" ")[0] ?? "") && !r.includes("/test-support/")),
    ).toEqual([]);
  });

  it("is imported by refs.ts and shared/** through the list of kinds, never by a path under kinds/", () => {
    const beside = new Map<string, string>();
    for (const e of readdirSync(SRC, { recursive: true, withFileTypes: true })) {
      if (!e.isFile() || !SOURCE.test(e.name)) continue;
      const path = relative(SRC, join(e.parentPath, e.name)).split("\\").join("/");
      if ((path === "refs.ts" || path.startsWith("shared/")) && !isTest(path)) {
        beside.set(path, readFileSync(join(SRC, path), "utf8"));
      }
    }
    expect([...beside.keys()]).toEqual(expect.arrayContaining(["refs.ts", "shared/index.ts"]));
    const into = [...importsOf(SRC, beside)].flatMap(([file, targets]) =>
      targets.flatMap((t) =>
        !t.pkg && t.kind !== null
          ? [`${file} imports ${t.path}, a file of the kind ${t.kind}`]
          : [],
      ),
    );
    expect(into).toEqual([]);
  });

  it("imports another kind in the allowed places only", () => {
    // adr imports no kind, and issues only adr's kind module, in link-kinds.ts.
    expect(crossKindImports(SRC, files)).toEqual(ALLOWED_CROSS_KIND);
    expect(ALLOWED_CROSS_KIND).toEqual([
      { from: "kinds/issues/link-kinds.ts", to: "kinds/adr/kind.ts" },
    ]);
  });
});

describe("the rules report what they say, on trees of text", () => {
  const ROOT = "/virtual/packages/ark/src";
  const ledger = 'import "@nikovirtala/ledger";';
  /** Two kinds that keep the rules, and what `extra` adds or replaces. */
  const tree = (extra: Record<string, string> = {}) =>
    new Map<string, string>(
      Object.entries({
        "kinds/adr/kind.ts": `${ledger}\nimport "./kind/rules.js";`,
        "kinds/adr/kind/rules.ts": ledger,
        "kinds/adr/log.ts": 'import "./kind.js";',
        "kinds/adr/cli.ts": 'import "@nikovirtala/ledger/cli";\nimport "./cli/run.js";',
        "kinds/adr/cli/run.ts": 'import "../log.js";',
        "kinds/adr/cli/mcp.ts": 'import "../mcp/server.js";',
        "kinds/adr/mcp/server.ts":
          'import "@nikovirtala/ledger/mcp";\nimport "@modelcontextprotocol/sdk/types.js";',
        "kinds/adr/test-support/events.ts":
          'import "@nikovirtala/ledger/testing";\nimport "../kind.js";',
        "kinds/adr/log.test.ts": 'import "./test-support/events.js";\nimport "../issues/kind.js";',
        "kinds/issues/kind.ts": ledger,
        "kinds/issues/link-kinds.ts": 'import "../adr/kind.js";',
        ...extra,
      }),
    );
  const kindsOf = (files: Map<string, string>) =>
    ["adr", "issues", "plan"].filter((k) => files.has(`kinds/${k}/kind.ts`));
  const check = (extra: Record<string, string> = {}) => {
    const files = tree(extra);
    return violations(ROOT, files, kindsOf(files));
  };

  it("finds nothing in the tree that keeps them", () => {
    expect(check()).toEqual([]);
  });

  it("a. a kind module that imports the other kind, CLI, MCP, test or other modules of its own kind", () => {
    const text = (spec: string) => `${ledger}\nimport "${spec}";`;
    const bad = (path: string, spec: string) => check({ [path]: text(spec) });
    expect(bad("kinds/adr/kind/rules.ts", `${UP}/${UP}/issues/kind.js`)).toContain(
      "kinds/adr/kind/rules.ts: a kind may not import kinds/issues/kind.ts, which is the kind issues, not ../../issues/kind.js",
    );
    expect(bad("kinds/issues/kind.ts", "../adr/kind.js")).toContain(
      "kinds/issues/kind.ts: the kind module may import only @nikovirtala/ledger and ./kind/**, not ../adr/kind.js",
    );
    expect(bad("kinds/adr/kind/rules.ts", "../cli/run.js")).toContain(
      "kinds/adr/kind/rules.ts: only cli.ts and cli/** may import CLI code, not ../cli/run.js",
    );
    expect(bad("kinds/adr/kind/rules.ts", "@nikovirtala/ledger/cli")).toContain(
      "kinds/adr/kind/rules.ts: the kind module may import only @nikovirtala/ledger and ./kind/**, not @nikovirtala/ledger/cli",
    );
    expect(bad("kinds/adr/kind/rules.ts", "../mcp/server.js")).toContain(
      "kinds/adr/kind/rules.ts: only cli/mcp.ts may import mcp/**, not ../mcp/server.js",
    );
    expect(bad("kinds/adr/kind/rules.ts", "@modelcontextprotocol/sdk/types.js")).toContain(
      "kinds/adr/kind/rules.ts: only mcp/** may import the MCP packages, not @modelcontextprotocol/sdk/types.js",
    );
    expect(bad("kinds/adr/kind/rules.ts", "../test-support/events.js")).toContain(
      "kinds/adr/kind/rules.ts: only tests and test-support/** may import test code, not ../test-support/events.js",
    );
    expect(bad("kinds/adr/kind/rules.ts", "../log.js")).toContain(
      "kinds/adr/kind/rules.ts: the kind module may import only @nikovirtala/ledger and ./kind/**, not ../log.js",
    );
    expect(bad("kinds/adr/kind.ts", "@nikovirtala/ark/package.json")).toContain(
      "kinds/adr/kind.ts: a kind may not import the ark package by name, not @nikovirtala/ark/package.json",
    );
  });

  it("a. what kind.ts reaches through its imports", () => {
    // kind/rules.ts is checked by itself: the chain is found from kind.ts even where it hides.
    const found = check({
      "kinds/adr/kind/rules.ts": `${ledger}\nimport "../log.js";`,
      "kinds/adr/log.ts": 'import "./cli/run.js";',
    });
    expect(found).toContain(
      "kinds/adr/kind.ts reaches kinds/adr/log.ts, which is not kind.ts or kind/**",
    );
    expect(found).toContain(
      "kinds/adr/kind.ts reaches kinds/adr/cli/run.ts, which is not kind.ts or kind/**",
    );
    expect(
      check({
        "kinds/issues/kind.ts": 'import "./extra.js";',
        "kinds/issues/extra.ts": 'import "@nikovirtala/ledger/mcp";',
      }),
    ).toContain("kinds/issues/kind.ts reaches the package @nikovirtala/ledger/mcp");
    expect(check({ "kinds/issues/kind.ts": 'import "../adr/kind.js";' })).toContain(
      "kinds/issues/kind.ts reaches kinds/adr/kind.ts, outside the kind issues",
    );
  });

  it("b. CLI code is imported only by cli.ts and cli/**", () => {
    expect(
      check({ "kinds/adr/log.ts": 'import "./cli/run.js";\nimport "@nikovirtala/ledger/cli";' }),
    ).toEqual([
      "kinds/adr/log.ts: only cli.ts and cli/** may import CLI code, not ./cli/run.js",
      "kinds/adr/log.ts: only cli.ts and cli/** may import CLI code, not @nikovirtala/ledger/cli",
    ]);
    expect(check({ "kinds/adr/mcp/server.ts": 'import "../cli/run.js";' })).toEqual([
      "kinds/adr/mcp/server.ts: only cli.ts and cli/** may import CLI code, not ../cli/run.js",
    ]);
  });

  it("c. test code is imported only by tests and test-support/**", () => {
    expect(
      check({
        "kinds/adr/log.ts":
          'import "@nikovirtala/ledger/testing";\nimport "./test-support/events.js";',
      }),
    ).toEqual([
      "kinds/adr/log.ts: only tests and test-support/** may import test code, not @nikovirtala/ledger/testing",
      "kinds/adr/log.ts: only tests and test-support/** may import test code, not ./test-support/events.js",
    ]);
  });

  it("c. a test file is imported only by tests and test-support/**", () => {
    expect(check({ "kinds/adr/log.ts": 'import "./log.test.js";' })).toEqual([
      "kinds/adr/log.ts: only tests may import a test file, not ./log.test.js",
    ]);
    expect(check({ "kinds/adr/helper.test.ts": 'import "./log.test.js";' })).toEqual([]);
  });

  it("every kind of source file is read, and every way to write a specifier", () => {
    const dir = "kinds/adr/kind";
    for (const ext of ["mts", "cts", "tsx", "js", "mjs", "cjs"]) {
      const file = `${dir}/x.${ext}`;
      expect(check({ [file]: `import "${UP}/${UP}/issues/log.js";` }), file).toContain(
        `${file}: a kind may not import kinds/issues/log.ts, which is the kind issues, not ${UP}/${UP}/issues/log.js`,
      );
    }
    expect(check({ [`${dir}/x.mts`]: 'import "@nikovirtala/ledger/mcp";' })).toContain(
      `${dir}/x.mts: only mcp/** may import the MCP packages, not @nikovirtala/ledger/mcp`,
    );
    // A .mts kind module that another .mts imports is reached from kind.ts, and so is a CLI .mts.
    const reached = check({
      "kinds/adr/kind.ts": `${ledger}\nimport "./kind/x.mjs";`,
      [`${dir}/x.mts`]: 'import "../log.mjs";',
      "kinds/adr/log.mts": 'import "./cli/run.mjs";',
      "kinds/adr/cli/run.mts": "",
    });
    expect(reached).toContain(
      "kinds/adr/kind.ts reaches kinds/adr/log.mts, which is not kind.ts or kind/**",
    );
    expect(reached).toContain(
      "kinds/adr/log.mts: only cli.ts and cli/** may import CLI code, not ./cli/run.mjs",
    );
    // A kind module in a .mts file is still a kind module, and a CLI in cli.mts a CLI.
    expect(check({ "kinds/adr/kind.mts": 'import "./log.js";' })).toContain(
      "kinds/adr/kind.mts: the kind module may import only @nikovirtala/ledger and ./kind/**, not ./log.js",
    );
    // A template literal without a placeholder is a specifier too.
    expect(
      check({ "kinds/issues/log.ts": `const x = import(\`${UP}/${UP}/kinds/adr/kind.js\`);` }),
    ).toEqual([
      `kinds/issues/log.ts: a kind may not import kinds/adr/kind.ts, which is the kind adr, not ${UP}/${UP}/kinds/adr/kind.js`,
    ]);
    expect(check({ "kinds/adr/log.ts": "await import('../issues/log.js');" })).toHaveLength(1);
  });

  it("d. MCP code is imported only by mcp/**, tests and test-support/**, and mcp/** by cli/mcp.ts", () => {
    expect(
      check({
        "kinds/adr/log.ts":
          'import "@nikovirtala/ledger/mcp";\nimport "@modelcontextprotocol/sdk/types.js";',
      }),
    ).toEqual([
      "kinds/adr/log.ts: only mcp/** may import the MCP packages, not @nikovirtala/ledger/mcp",
      "kinds/adr/log.ts: only mcp/** may import the MCP packages, not @modelcontextprotocol/sdk/types.js",
    ]);
    expect(check({ "kinds/adr/cli/run.ts": 'import "../mcp/server.js";' })).toEqual([
      "kinds/adr/cli/run.ts: only cli/mcp.ts may import mcp/**, not ../mcp/server.js",
    ]);
    // Tests and test-support/** may use both.
    expect(
      check({
        "kinds/adr/mcp/server.test.ts":
          'import "@modelcontextprotocol/sdk/client/index.js";\nimport "./server.js";',
        "kinds/adr/test-support/mcp.ts":
          'import "@nikovirtala/ledger/mcp";\nimport "../mcp/server.js";',
      }),
    ).toEqual([]);
  });

  it("e. a kind imports no other kind, and nothing outside its folder, from a library file", () => {
    expect(check({ "kinds/adr/log.ts": 'import "../issues/log.js";' })).toEqual([
      "kinds/adr/log.ts: a kind may not import kinds/issues/log.ts, which is the kind issues, not ../issues/log.js",
    ]);
    expect(check({ "kinds/issues/log.ts": 'import "../adr/log.js";' })).toEqual([
      "kinds/issues/log.ts: a kind may not import kinds/adr/log.ts, which is the kind adr, not ../adr/log.js",
    ]);
    // Not even the file that has the one exception, for anything but the one import.
    expect(
      check({
        "kinds/issues/link-kinds.ts": 'import "../adr/kind.js";\nimport "../adr/index.js";',
      }),
    ).toEqual([
      "kinds/issues/link-kinds.ts: a kind may not import kinds/adr/index.ts, which is the kind adr, not ../adr/index.js",
    ]);
    expect(check({ "kinds/issues/log.ts": 'import "../adr/kind.js";' })).toEqual([
      "kinds/issues/log.ts: a kind may not import kinds/adr/kind.ts, which is the kind adr, not ../adr/kind.js",
    ]);
    // adr may not import issues' link-kinds.ts, the other way round.
    expect(check({ "kinds/adr/log.ts": 'import "../issues/link-kinds.js";' })).toHaveLength(1);
    // Outside every kind: a file beside the kinds, another package's source.
    expect(
      check({
        "kinds/adr/log.ts": `import "${UP}/${UP}/cli.js";\nimport "${UP}/${UP}/${UP}/${UP}/ledger/src/index.js";`,
      }),
    ).toEqual([
      "kinds/adr/log.ts: a kind may not import cli.ts, which is outside every kind, not ../../cli.js",
      "kinds/adr/log.ts: a kind may not import ../../ledger/src/index.ts, which is outside every kind, not ../../../../ledger/src/index.js",
    ]);
    // The package by its name, in any form.
    for (const spec of [
      "@nikovirtala/ark",
      "@nikovirtala/ark/kind",
      "@nikovirtala/ark/issues/kind",
    ]) {
      expect(check({ "kinds/adr/log.ts": `import "${spec}";` })).toEqual([
        `kinds/adr/log.ts: a kind may not import the ark package by name, not ${spec}`,
      ]);
    }
    // Tests and test-support/** may set up another kind's logs.
    expect(
      check({
        "kinds/issues/log.test.ts": 'import "../adr/index.js";',
        "kinds/issues/test-support/x.ts": `import "${UP}/${UP}/adr/index.js";`,
      }),
    ).toEqual([]);
  });

  it("e. a kind imports neither the list of kinds nor the server of the package (kinds.ts, kinds-present.ts, mcp/**)", () => {
    // The list reaches the kinds, not the other way round (ADR-0036), from any depth of a kind.
    expect(
      check({
        "kinds/adr/log.ts": `import "${UP}/${UP}/kinds.js";`,
        "kinds/adr/cli/run.ts": `import "${UP}/${UP}/${UP}/kinds-present.js";`,
        "kinds/issues/log.ts": `import "${UP}/${UP}/mcp/server.js";`,
        "kinds/issues/mcp/server.ts": `import "${UP}/${UP}/${UP}/mcp/server.js";`,
      }),
    ).toEqual([
      "kinds/adr/log.ts: a kind may not import kinds.ts, which is outside every kind, not ../../kinds.js",
      "kinds/adr/cli/run.ts: a kind may not import kinds-present.ts, which is outside every kind, not ../../../kinds-present.js",
      "kinds/issues/log.ts: a kind may not import mcp/server.ts, which is outside every kind, not ../../mcp/server.js",
      "kinds/issues/mcp/server.ts: a kind may not import mcp/server.ts, which is outside every kind, not ../../../mcp/server.js",
    ]);
    // Test code is held to it too, unless it is a test or test-support, which set up other kinds' logs.
    expect(check({ "kinds/adr/log.test.ts": `import "${UP}/${UP}/kinds.js";` })).toEqual([]);
  });

  it("e. a kind imports neither the ref resolver nor the shared verbs (refs.ts, shared/**)", () => {
    // The resolver and the table reach the kinds through the list, never the other way (ADR-0036).
    expect(
      check({
        "kinds/adr/log.ts": `import "${UP}/${UP}/refs.js";`,
        "kinds/adr/cli/run.ts": `import "${UP}/${UP}/${UP}/shared/index.js";`,
        "kinds/issues/log.ts": `import "${UP}/${UP}/shared/show.js";`,
        "kinds/issues/kind/rules.ts": `${ledger}\nimport "${UP}/${UP}/${UP}/refs.js";`,
      }),
    ).toEqual(
      expect.arrayContaining([
        "kinds/adr/log.ts: a kind may not import refs.ts, which is outside every kind, not ../../refs.js",
        "kinds/adr/cli/run.ts: a kind may not import shared/index.ts, which is outside every kind, not ../../../shared/index.js",
        "kinds/issues/log.ts: a kind may not import shared/show.ts, which is outside every kind, not ../../shared/show.js",
        "kinds/issues/kind/rules.ts: a kind may not import refs.ts, which is outside every kind, not ../../../refs.js",
      ]),
    );
    expect(check({ "kinds/adr/log.test.ts": `import "${UP}/${UP}/refs.js";` })).toEqual([]);
  });

  it("e. sees another kind whichever way a specifier climbs out of its folder and comes back", () => {
    const from = (spec: string) => check({ "kinds/issues/log.ts": `import "${spec}";` });
    for (const spec of [
      "../adr/index.js",
      `${UP}/${UP}/kinds/adr/index.js`,
      `${UP}/${UP}/${UP}/src/kinds/adr/index.js`,
      `${UP}/${UP}/${UP}/${UP}/ark/src/kinds/adr/./index.js`,
    ]) {
      expect(from(spec), spec).toEqual([
        `kinds/issues/log.ts: a kind may not import kinds/adr/index.ts, which is the kind adr, not ${spec}`,
      ]);
    }
    expect(
      check({
        "kinds/issues/kind/rules.ts": `${ledger}\nimport "${UP}/${UP}/${UP}/kinds/adr/kind.js";`,
      }),
    ).toContain(
      "kinds/issues/kind/rules.ts: the kind module may import only @nikovirtala/ledger and ./kind/**, not ../../../kinds/adr/kind.js",
    );
    // A path that climbs and comes back into its own kind is its own kind.
    expect(from(`${UP}/${UP}/kinds/issues/kind.js`)).toEqual([]);
  });

  it("the allowed import is listed, one pair, and is allowed in no other place", () => {
    expect(crossKindImports(ROOT, tree())).toEqual(ALLOWED_CROSS_KIND);
    expect(
      crossKindImports(ROOT, tree({ "kinds/adr/log.ts": 'import "../issues/log.js";' })),
    ).toEqual([{ from: "kinds/adr/log.ts", to: "kinds/issues/log.ts" }, ...ALLOWED_CROSS_KIND]);
    // Without the entry, the import is a violation.
    const files = tree();
    expect(violations(ROOT, files, kindsOf(files), [])).toEqual([
      "kinds/issues/link-kinds.ts: a kind may not import kinds/adr/kind.ts, which is the kind adr, not ../adr/kind.js",
    ]);
  });

  it("a kind that has no kind.ts", () => {
    const files = tree({ "kinds/plan/log.ts": "" });
    expect(violations(ROOT, files, ["adr", "issues", "plan"])).toEqual([
      "kinds/plan: a kind has a kind.ts",
    ]);
  });
});

describe("a kind that is added is covered without a change here", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  /** A copy of the two kinds' import graph's shape, with a third kind `plan`, under a temporary src. */
  function sourceWith(files: Record<string, string>): string {
    const base = mkdtempSync(join(tmpdir(), "ark-kinds-"));
    dirs.push(base);
    const src = join(base, "packages", "ark", "src");
    const all: Record<string, string> = {
      "kinds/adr/kind.ts": 'import "@nikovirtala/ledger";',
      "kinds/issues/kind.ts": 'import "@nikovirtala/ledger";',
      "kinds/plan/kind.ts": 'import "@nikovirtala/ledger";',
      ...files,
    };
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(dirname(join(src, path)), { recursive: true });
      writeFileSync(join(src, path), text);
    }
    return src;
  }

  const found = (src: string) => violations(src, readKinds(src), discoverKinds(src));

  it("finds the folder and holds it to every rule", () => {
    const clean = sourceWith({});
    expect(discoverKinds(clean)).toEqual(["adr", "issues", "plan"]);
    expect(found(clean)).toEqual([]);

    const broken = sourceWith({
      "kinds/plan/kind.ts": 'import "../adr/kind.js";',
      "kinds/plan/log.ts": 'import "../issues/log.js";\nimport "@nikovirtala/ledger/mcp";',
      "kinds/plan/kind/rules.ts": 'import "../cli/run.js";',
      "kinds/plan/cli/run.ts": "",
    });
    expect(found(broken)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("kinds/plan/kind.ts: the kind module may import only"),
        expect.stringContaining("kinds/plan/log.ts: a kind may not import kinds/issues/log.ts"),
        expect.stringContaining("kinds/plan/log.ts: only mcp/** may import the MCP packages"),
        expect.stringContaining(
          "kinds/plan/kind/rules.ts: only cli.ts and cli/** may import CLI code",
        ),
        expect.stringContaining(
          "kinds/plan/kind.ts reaches kinds/adr/kind.ts, outside the kind plan",
        ),
      ]),
    );
  });

  it("holds the kinds that exist to the same rules from anywhere under src", () => {
    // A file beside the kinds is not read, and a kind that imports it is a violation.
    const src = sourceWith({
      "cli.ts": 'import "./kinds/adr/kind.js";',
      "kinds.ts": 'import "./kinds/plan/kind.js";',
      "kinds/plan/log.ts": `import "${UP}/${UP}/kinds.js";`,
    });
    expect(found(src)).toEqual([
      "kinds/plan/log.ts: a kind may not import kinds.ts, which is outside every kind, not ../../kinds.js",
    ]);
  });
});

// The suite commands (src/suite/) act on every kind through `KINDS` and name none: a kind that is
// added is run by `ark verify`, `index`, `sources` and `hooks` without a change there (ARK-38).
//
//  s1. no file under src/suite/, a test included, imports a file under src/kinds/ or a package of ark
//      (the tests reach a kind's helpers through src/test-support/);
//  s2. the code of a file that isn't a test, comments left out, holds no kind's name: not `adr`, not
//      `issues`, not one that is added.

/** Every source file under `<src>/suite`, by its path below src, with its text. */
export function readSuite(srcDir: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(join(srcDir, "suite"), {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !SOURCE.test(entry.name)) continue;
    const path = relative(srcDir, join(entry.parentPath, entry.name)).split("\\").join("/");
    files.set(path, readFileSync(join(srcDir, path), "utf8"));
  }
  return files;
}

/** One line for each import of a suite file that leads into a kind, and for each kind it names. */
export function suiteViolations(
  root: string,
  files: ReadonlyMap<string, string>,
  kinds: readonly string[],
): string[] {
  const out: string[] = [];
  for (const [file, targets] of importsOf(root, files)) {
    if (!file.startsWith("suite/")) continue;
    for (const t of targets) {
      if (t.pkg ? ARK_PACKAGE.test(t.spec) : t.kind !== null) {
        out.push(
          `${file}: the suite may not import ${t.spec}, which is a kind or the package itself`,
        );
      }
    }
  }
  for (const [file, text] of files) {
    if (!file.startsWith("suite/") || isTest(file)) continue;
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    for (const k of kinds) {
      if (new RegExp(`\\b${k}\\b`).test(code)) out.push(`${file}: the code names the kind ${k}`);
    }
  }
  return out;
}

describe("the suite commands (s1, s2)", () => {
  const kinds = discoverKinds(SRC);
  const files = readSuite(SRC);

  it("reads the commands, and not an empty folder", () => {
    for (const f of ["verify", "index-command", "sources", "hooks"]) {
      expect([...files.keys()]).toContain(`suite/${f}.ts`);
    }
  });

  it("imports no kind and names none", () => {
    expect(suiteViolations(SRC, files, kinds)).toEqual([]);
  });

  it("finds an import of a kind, of a kind that is added, and a name in the code", () => {
    const text = new Map([
      ["suite/verify.ts", 'import { adrKind } from "../kinds/adr/kind.js";'],
      ["suite/hooks.ts", 'import "../kinds/plan/log.js";\nconst x = "plan";'],
      ["suite/sources.test.ts", 'import "../kinds/issues/test-support/cli.js";'],
      [
        "suite/index-command.ts",
        'import "@nikovirtala/ark";\n// adr and issues, in a comment\nconst ok = "kinds";',
      ],
      ["suite/common.ts", 'import { KINDS } from "../kinds.js";\nimport "@nikovirtala/ledger";'],
      ["kinds/adr/kind.ts", ""],
    ]);
    expect(suiteViolations("/src", text, ["adr", "issues", "plan"])).toEqual([
      "suite/verify.ts: the suite may not import ../kinds/adr/kind.js, which is a kind or the package itself",
      "suite/hooks.ts: the suite may not import ../kinds/plan/log.js, which is a kind or the package itself",
      "suite/sources.test.ts: the suite may not import ../kinds/issues/test-support/cli.js, which is a kind or the package itself",
      "suite/index-command.ts: the suite may not import @nikovirtala/ark, which is a kind or the package itself",
      "suite/verify.ts: the code names the kind adr",
      "suite/hooks.ts: the code names the kind plan",
    ]);
  });
});

// f. The built CLIs: what `--version` resolves, in a fresh process with a hook that records it.
const built = (rel: string) => {
  const path = join(PACKAGE, rel);
  try {
    return realpathSync(path);
  } catch {
    throw new Error(`${path} is missing; run \`pnpm build\` first`);
  }
};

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

/** The files and every URL resolved by `node <entry> <args>`, and the sources of those files. */
function loadedBy(
  entry: string,
  args: readonly string[] = ["--version"],
): { files: string[]; urls: string[]; sources: string[] } {
  const out = spawnSync(process.execPath, ["--import", RECORDER, entry, ...args], {
    encoding: "utf8",
  });
  expect(out.status, out.stderr).toBe(0);
  const urls = JSON.parse(out.stderr.split("\nRESOLVED ").at(-1) ?? "[]") as string[];
  const files = [
    ...new Set(
      urls.filter((u) => u.startsWith("file:")).map((u) => realpathSync(fileURLToPath(u))),
    ),
  ];
  // The built chunks have hashed names; their source maps say which of the sources are in them.
  const sources = sourcesOf(files.filter((f) => f.startsWith(join(PACKAGE, "dist"))));
  return { files, urls, sources };
}

describe("the built CLIs (f)", () => {
  // ledger is bundled into dist/, so MCP code is no longer a file of ledger's: it is a chunk of
  // ark's, found by its sources, and the SDK and ajv (a dependency of ledger's MCP code) by URL.
  const noMcp = (r: { files: string[]; urls: string[]; sources: string[] }) => {
    expect(r.urls.filter((u) => /\/node_modules\/(?:@modelcontextprotocol|ajv)\//.test(u))).toEqual(
      [],
    );
    expect(mcpSources(r.sources)).toEqual([]);
  };

  it("`adr --version` loads no MCP code and none of issues'", () => {
    const entry = built("dist/cli.js");
    const r = loadedBy(entry);
    expect(r.files).toContain(entry);
    expect(r.sources.length).toBeGreaterThan(0);
    noMcp(r);
    expect(r.sources.filter((s) => s.includes("/kinds/issues/"))).toEqual([]);
  });

  it("`issues --version` loads no MCP code and no CLI code of adr", () => {
    const entry = built("dist/issues-cli.js");
    const r = loadedBy(entry);
    expect(r.files).toContain(entry);
    expect(r.sources.length).toBeGreaterThan(0);
    noMcp(r);
    expect(r.sources.filter((s) => /\/kinds\/adr\/cli(?:\/|\.ts$)/.test(s))).toEqual([]);
    // What it loads of adr is the kind, which link-kinds.ts names.
    expect(r.sources).toContain("../src/kinds/adr/kind.ts");
  });

  it.each([
    [["--version"]],
    [["help", "mcp"]],
    [["adr", "--version"]],
    [["issues", "--version"]],
  ] as const)("`ark %s` loads no MCP code", (args) => {
    const entry = built("dist/ark.js");
    const r = loadedBy(entry, args);
    expect(r.files).toContain(entry);
    noMcp(r);
  });

  it("has MCP code to look for: each kind of MCP source is in a chunk of dist", () => {
    // A check that finds nothing because the maps name no MCP source would pass for the wrong reason.
    const dist = join(PACKAGE, "dist");
    const all = readdirSync(dist)
      .filter((f) => f.endsWith(".js.map"))
      .flatMap(
        (f) => (JSON.parse(readFileSync(join(dist, f), "utf8")) as { sources: string[] }).sources,
      )
      .map((s) => posix.normalize(s));
    for (const re of MCP_SOURCE)
      expect(
        all.some((s) => re.test(s)),
        String(re),
      ).toBe(true);
  });
});

// ledger is private and bundled: no built file imports it, and the manifest doesn't need it.
describe("ledger is bundled into the package", () => {
  const dist = join(PACKAGE, "dist");
  const bundles = readdirSync(dist).filter((f) => f.endsWith(".js"));

  it("is imported by no file of dist", () => {
    expect(bundles.length).toBeGreaterThan(5);
    const importing = bundles.filter((f) =>
      [...readFileSync(join(dist, f), "utf8").matchAll(SPECIFIER)].some((m) =>
        (m[2] ?? m[3] ?? "").startsWith("@nikovirtala/ledger"),
      ),
    );
    expect(importing).toEqual([]);
  });

  it("holds ledger's code in the bundles, its CLI, MCP and core", () => {
    const text = bundles.map((f) => readFileSync(join(dist, f), "utf8")).join("\n");
    expect(text).toContain("function runCli(");
    expect(text).toContain("function createMcpServer(");
    expect(text).toContain('Symbol.for("@nikovirtala/ledger/kind")');
  });

  it("imports only what package.json lists as a dependency", () => {
    const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    const names = new Set<string>();
    for (const f of bundles) {
      for (const m of readFileSync(join(dist, f), "utf8").matchAll(SPECIFIER)) {
        const spec = m[2] ?? m[3] ?? "";
        // Strings of the code that follow `from` or `import` are no package names: they have spaces.
        if (!/^(?:@[\w.-]+\/)?[\w.-]+(?:\/[\w./-]+)?$/.test(spec) || spec.startsWith("node:"))
          continue;
        if (spec.startsWith(".")) continue;
        names.add(
          spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : (spec.split("/")[0] ?? ""),
        );
      }
    }
    expect([...names].sort()).toEqual(Object.keys(manifest.dependencies).sort());
    expect(Object.keys(manifest.dependencies)).not.toContain("@nikovirtala/ledger");
  });
});

// g. The package exports only ./package.json.
describe("the package exports (g)", () => {
  it("lists only ./package.json", () => {
    const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as {
      exports: unknown;
    };
    expect(manifest.exports).toEqual({ "./package.json": "./package.json" });
  });

  it("packs the bundles and their source maps, and no declarations (nothing resolves them)", () => {
    const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as {
      files: string[];
    };
    expect(manifest.files).toEqual(["dist/*.js", "dist/*.js.map"]);
  });

  /** What `import(spec)` does in a fresh process in the package's folder, where its name resolves to itself. */
  const importing = (spec: string) =>
    spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `try { await import(${JSON.stringify(spec)}); console.log("imported"); } catch (e) { console.log(e.code); }`,
      ],
      { cwd: PACKAGE, encoding: "utf8" },
    );

  it.each([
    "@nikovirtala/ark",
    "@nikovirtala/ark/kind",
    "@nikovirtala/ark/issues",
    "@nikovirtala/ark/issues/kind",
  ])("refuses import(%j) with ERR_PACKAGE_PATH_NOT_EXPORTED", (spec) => {
    const out = importing(spec);
    expect(out.stderr).toBe("");
    expect(out.stdout.trim()).toBe("ERR_PACKAGE_PATH_NOT_EXPORTED");
  });

  it("still resolves @nikovirtala/ark/package.json", () => {
    const out = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `console.log(import.meta.resolve("@nikovirtala/ark/package.json"));`,
      ],
      { cwd: PACKAGE, encoding: "utf8" },
    );
    expect(out.stderr).toBe("");
    expect(realpathSync(fileURLToPath(out.stdout.trim()))).toBe(
      join(realpathSync(PACKAGE), "package.json"),
    );
  });
});
