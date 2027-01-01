import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createTempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SHARED_VERB_NAMES } from "./shared/index.js";
import { mcpSources, sourcesOf } from "./test-support/built-sources.js";

// `ark` runs the built dist/ark.js, as `adr` and `issues` run theirs: what a user gets is tested,
// and `pnpm build` comes first (the other CLI tests of this package say the same).
const dist = (name: string) => fileURLToPath(new URL(`../dist/${name}`, import.meta.url));
const ARK = dist("ark.js");
const ADR = dist("cli.js");
const ISSUES = dist("issues-cli.js");
const DIST = realpathSync(dist(""));
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };
/** What the error for an unknown command lists. */
const COMMANDS =
  "adr, issues, mcp, verify, index, sources, hooks, show, list, for, templates, link, unlink and help";
/** The suite commands that act on every log (ARK-38). */
const SUITE = ["verify", "index", "sources", "hooks"] as const;

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function node(script: string, args: readonly string[], cwd?: string, env?: NodeJS.ProcessEnv): Run {
  if (!existsSync(script)) throw new Error(`${script} is missing; run \`pnpm build\` first`);
  const r = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    ...(cwd === undefined ? {} : { cwd }),
    env: { ...process.env, ARK_AGENT: undefined, ARK_ON_BEHALF_OF: undefined, ...env },
  });
  if (r.error !== undefined) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const ark = (...args: string[]) => node(ARK, args);

describe("the ark binary", () => {
  it("is built executable, with a shebang", () => {
    expect(readFileSync(ARK, "utf8").startsWith("#!/usr/bin/env node\n")).toBe(true);
    expect(statSync(ARK).mode & 0o111).not.toBe(0);
  });

  it("is the `ark` bin of the package", () => {
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
    );
    expect(manifest.bin).toMatchObject({
      ark: "./dist/ark.js",
      adr: "./dist/cli.js",
      issues: "./dist/issues-cli.js",
    });
  });

  it.each([["--version"], ["-V"]])("prints the version with %s", (flag) => {
    expect(ark(flag)).toEqual({ status: 0, stdout: `${version}\n`, stderr: "" });
  });

  it.each([[[]], [["--help"]], [["-h"]], [["help"]]] as const)(
    "prints its help with `ark %s`, exit 0",
    (args) => {
      const r = ark(...args);
      expect(r.status).toBe(0);
      expect(r.stderr).toBe("");
      expect(r.stdout).toContain("Usage: ark [global options] <command> [options]");
      for (const name of ["adr", "issues", "mcp", ...SUITE, "help"])
        expect(r.stdout).toMatch(new RegExp(`^  ${name}\\b`, "m"));
    },
  );

  it("prints a kind's help with `ark help adr` and `ark help issues`, and a command's with `ark help issues list`", () => {
    expect(ark("help", "adr")).toMatchObject({ status: 0 });
    expect(ark("help", "adr").stdout).toContain("Usage: adr [global options] <command> [options]");
    expect(ark("help", "issues").stdout).toContain(
      "Usage: issues [global options] <command> [options]",
    );
    expect(ark("help", "issues", "list").stdout).toContain("Usage: issues list ");
  });

  it.each([["bogus"]])("exits 2 and names what exists for `ark %s`", (command) => {
    const r = ark(command);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toBe(
      `ark: error: unknown command "${command}"; the commands are ${COMMANDS}\n`,
    );
  });

  it.each(SUITE)(
    "prints the help of `ark %s` the same way three ways, under the name ark",
    (name) => {
      const help = ark("help", name);
      expect(help.status).toBe(0);
      expect(help.stderr).toBe("");
      expect(help.stdout).toContain(`Usage: ark ${name}`);
      expect(ark(name, "--help")).toEqual(help);
      expect(ark(name, "-h")).toEqual(help);
    },
  );

  it.each(SUITE)("doesn't offer --root in the help of `ark %s`, which refuses it", (name) => {
    const help = ark("help", name).stdout;
    expect(help).toMatch(/--root <dir> +not accepted: it names one log, so it needs a kind/);
    expect(help).not.toContain("the log directory (default: from the config)");
    // A kind's own help keeps the option.
    expect(ark("adr", "verify", "--help").stdout).toMatch(
      /--root <dir> +the log directory \(default: from the config\)/,
    );
  });

  it.each(
    SHARED_VERB_NAMES.filter(
      (v) => !["show", "list", "for", "templates", "link", "unlink"].includes(v),
    ),
  )("doesn't show or run the shared verb %s before it is built", (verb) => {
    const unknown = `ark: error: unknown command "${verb}"; the commands are ${COMMANDS}\n`;
    expect(ark(verb)).toEqual({ status: 2, stdout: "", stderr: unknown });
    expect(ark(verb, "--help")).toEqual({ status: 2, stdout: "", stderr: unknown });
    expect(ark("help", verb)).toEqual({ status: 2, stdout: "", stderr: unknown });
    expect(ark("--help").stdout).not.toMatch(new RegExp(`^  ${verb}\\b`, "m"));
  });

  it("lists `list` in its help, prints its help without loading kinds, and takes no --root", () => {
    expect(ark("--help").stdout).toMatch(/^ {2}list +list the records of every kind\b/m);
    const help = ark("list", "--help");
    expect(help.status).toBe(0);
    expect(help.stderr).toBe("");
    expect(help.stdout).toContain("Usage: ark list [--kind <kind>]");
    expect(help.stdout).toMatch(/--assignee <who\|me> +only issues assigned to <who>/);
    expect(ark("help", "list")).toEqual(help);
    expect(ark("list", "-h")).toEqual(help);
    const root = ark("list", "--root", "docs/adr");
    expect(root.status).toBe(2);
    expect(root.stdout).toBe("");
    expect(root.stderr).toContain("ark list does not take --root");
    expect(root.stderr).toContain("ark adr list --root");
    expect(root.stderr).toContain("ark issues list --root");
  });

  it.each([
    ["for", "find the records of every kind that govern paths", "Usage: ark for <path>…"],
    ["templates", "print the templates of every kind", "Usage: ark templates"],
  ])(
    "lists `%s` in its help, prints its help without loading kinds, and takes no --root",
    (verb, summary, usage) => {
      expect(ark("--help").stdout).toMatch(new RegExp(`^ {2}${verb} +${summary}\\b`, "m"));
      const help = ark(verb, "--help");
      expect(help.status).toBe(0);
      expect(help.stderr).toBe("");
      expect(help.stdout).toContain(usage);
      expect(ark("help", verb)).toEqual(help);
      expect(ark(verb, "-h")).toEqual(help);
      const root = ark(...(verb === "for" ? ["for", "x"] : ["templates"]), "--root", "docs/adr");
      expect(root.status).toBe(2);
      expect(root.stdout).toBe("");
      expect(root.stderr).toContain(`ark ${verb} does not take --root`);
    },
  );

  it("lists `show` in its help, prints its help without loading kinds, and takes no --root", () => {
    expect(ark("--help").stdout).toMatch(/^ {2}show +show one record of any kind\b/m);
    const help = ark("show", "--help");
    expect(help.status).toBe(0);
    expect(help.stderr).toBe("");
    expect(help.stdout).toContain("Usage: ark show <ref>");
    expect(ark("help", "show")).toEqual(help);
    expect(ark("show", "-h")).toEqual(help);
    const root = ark("show", "x", "--root", "docs/adr");
    expect(root.status).toBe(2);
    expect(root.stdout).toBe("");
    expect(root.stderr).toContain("ark show does not take --root");
    expect(root.stderr).toContain("ark adr show --root");
  });

  it("exits 2 for an unknown flag before a command, and for `--`", () => {
    for (const args of [["--bogus"], ["--bogus", "adr", "list"], ["--"]]) {
      const r = ark(...args);
      expect(r.status, args.join(" ")).toBe(2);
      expect(r.stderr).toContain(COMMANDS);
    }
  });

  it("exits 2 for `ark help <unknown>`", () => {
    const r = ark("help", "bogus");
    expect(r.status).toBe(2);
    expect(r.stderr).toBe(`ark: error: unknown command "bogus"; the commands are ${COMMANDS}\n`);
  });

  it.each([
    [["--json", "bogus"]],
    [["bogus", "--json"]],
    [["help", "bogus", "--json"]],
    [["--bogus", "--json"]],
    [["--json", "--help", "bogus"]],
    [["--json", "--root"]],
    [["--json", "help", "--ref"]],
  ] as const)("writes an ark-error/v1 document on stdout for `ark %s`", (args) => {
    const r = ark(...args);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(COMMANDS);
    const doc = JSON.parse(r.stdout);
    expect(doc.format).toBe("ark-error/v1");
    expect(doc.error.code).toBe("usage");
    expect(doc.error.message).toContain(`the commands are ${COMMANDS}`);
  });

  it("takes --root and --ref, with their values, in `ark help`", () => {
    const adr = ark("help", "adr").stdout;
    const list = ark("help", "adr", "list").stdout;
    for (const args of [
      ["help", "--root", "docs/adr", "adr"],
      ["help", "--ref", "main", "adr"],
      ["--root", "docs/adr", "help", "adr"],
    ]) {
      expect(ark(...args), args.join(" ")).toEqual({ status: 0, stdout: adr, stderr: "" });
    }
    expect(ark("help", "--root", "docs/adr", "adr", "list")).toEqual({
      status: 0,
      stdout: list,
      stderr: "",
    });
    expect(ark("help", "--ref", "main", "adr", "list").stdout).toBe(list);
  });

  it.each([
    [["--help", "bogus"]],
    [["-h", "bogus"]],
    [["--version", "bogus"]],
    [["-V", "bogus"]],
    [["--root", "x", "-V", "bogus"]],
  ] as const)("exits 2 for an unknown command after a flag, as in `ark %s`", (args) => {
    const r = ark(...args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toBe(`ark: error: unknown command "bogus"; the commands are ${COMMANDS}\n`);
  });

  it.each([
    [["--root"]],
    [["--ref"]],
    [["help", "--root"]],
    [["help", "adr", "--ref"]],
    [["--help", "--root"]],
  ] as const)("exits 2 for a --root or --ref with no value, as in `ark %s`", (args) => {
    const r = ark(...args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/error: .*(needs a value|missing)/);
  });
});

// Each test spawns node a dozen times or more, and a full run of the suite loads the machine.
describe("ark adr and ark issues", { timeout: 120_000 }, () => {
  let repo: Awaited<ReturnType<typeof createTempRepo>>;
  beforeAll(async () => {
    repo = await createTempRepo({ files: { "README.md": "readme\n" } });
  });
  afterAll(async () => {
    await repo.dispose();
  });
  const run = (script: string, args: readonly string[]) => node(script, args, repo.root, repo.env);

  it("run the same code as the binaries: same output and exit code, for reads, refusals and --json", () => {
    const cases: readonly (readonly [script: string, tool: string, args: readonly string[]])[] = [
      [ADR, "adr", ["--version"]],
      [ADR, "adr", ["list"]],
      [ADR, "adr", ["list", "--json"]],
      [ADR, "adr", ["show", "zzzzzzzz"]],
      [ADR, "adr", ["show", "zzzzzzzz", "--json"]],
      [ADR, "adr", ["help", "list"]],
      [ADR, "adr", ["bogus"]],
      [ADR, "adr", []],
      [ISSUES, "issues", ["--version"]],
      [ISSUES, "issues", ["list"]],
      [ISSUES, "issues", ["list", "--json"]],
      [ISSUES, "issues", ["show", "zzzzzzzz"]],
      [ISSUES, "issues", ["show", "zzzzzzzz", "--json"]],
      [ISSUES, "issues", ["new"]],
      [ISSUES, "issues", ["--bogus", "list"]],
    ];
    for (const [script, tool, args] of cases) {
      const direct = run(script, args);
      const viaArk = run(ARK, [tool, ...args]);
      expect(viaArk, `${tool} ${args.join(" ")}`).toEqual(direct);
    }
  });

  it("exit non-zero with the tool's own name in the error", () => {
    const adr = run(ARK, ["adr", "show", "zzzzzzzz"]);
    expect(adr.status).toBe(2);
    expect(adr.stderr).toBe("adr: error: unknown decision zzzzzzzz\n");
    const issues = run(ARK, ["issues", "show", "zzzzzzzz"]);
    expect(issues.status).toBe(2);
    expect(issues.stderr).toMatch(/^issues: error: /);
  });

  it("pass the flags before the kind on, as the tools take them anywhere", () => {
    const direct = run(ISSUES, ["--json", "list"]);
    expect(direct.status).toBe(0);
    expect(run(ARK, ["--json", "issues", "list"])).toEqual(direct);
    expect(run(ARK, ["--ref", "HEAD", "--json", "issues", "list"])).toEqual(
      run(ISSUES, ["--ref", "HEAD", "--json", "list"]),
    );
    expect(run(ARK, ["--root", "elsewhere", "adr", "list", "--json"])).toEqual(
      run(ADR, ["--root", "elsewhere", "list", "--json"]),
    );
    expect(run(ARK, ["--json", "adr", "show", "zzzzzzzz"])).toEqual(
      run(ADR, ["--json", "show", "zzzzzzzz"]),
    );
  });

  it("let a flag before the kind that the kind refuses fail as the kind does", () => {
    const r = run(ARK, ["--ref", "HEAD", "issues", "new", "x"]);
    expect(r).toEqual(run(ISSUES, ["--ref", "HEAD", "new", "x"]));
    expect(r.status).toBe(2);
  });

  it("print -V and --help of the kind after it, and the version of ark before it", () => {
    expect(run(ARK, ["adr", "-V"]).stdout).toBe(`${version}\n`);
    expect(run(ARK, ["issues", "--help"])).toEqual(run(ISSUES, ["--help"]));
    expect(run(ARK, ["-V", "adr"]).stdout).toBe(`${version}\n`);
  });
});

// Modules each entry loads (a resolve hook, as in kinds/adr/kind-isolation.test.ts). The kinds'
// own tests check theirs; these check that `ark` loads one kind at most, and never MCP code.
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

function resolvedBy(script: string, args: readonly string[]): string[] {
  const out = spawnSync(process.execPath, ["--import", RECORDER, script, ...args], {
    encoding: "utf8",
  });
  expect(out.status, out.stderr).toBe(0);
  const urls = JSON.parse(out.stderr.split("\nRESOLVED ").at(-1) ?? "[]") as string[];
  return urls
    .filter((u) => u.startsWith("file:") || u.includes("/@modelcontextprotocol/"))
    .map((u) => (u.startsWith("file:") ? realpathSync(fileURLToPath(u)) : u));
}

describe("what ark loads", () => {
  // ledger is bundled into dist/, so its MCP code is a chunk of ark's: found by the chunk's sources.
  const noMcp = (files: readonly string[]) => {
    expect(files.filter((f) => /\/node_modules\/(?:@modelcontextprotocol|ajv)\//.test(f))).toEqual(
      [],
    );
    expect(files.filter((f) => f.includes("/@modelcontextprotocol/"))).toEqual([]);
    expect(mcpSources(sourcesOf(files.filter((f) => f.startsWith(DIST))))).toEqual([]);
  };
  /** The files of `script` that hold the code of a kind's CLI (its `adrCli` or `issuesCli`). */
  const holding = (files: readonly string[], text: string) =>
    files.filter((f) => f.endsWith(".js") && readFileSync(f, "utf8").includes(text));

  it("`ark --version` loads no kind and no MCP code", () => {
    const files = resolvedBy(ARK, ["--version"]);
    expect(files).toContain(realpathSync(ARK));
    noMcp(files);
    expect(holding(files, "function issuesCli(")).toEqual([]);
    expect(holding(files, "function adrCli(")).toEqual([]);
    expect(files).not.toContain(realpathSync(ADR));
    expect(files).not.toContain(realpathSync(ISSUES));
  });

  it.each(SUITE.flatMap((name) => [[["help", name]], [[name, "--help"]], [[name, "-V"]]] as const))(
    "`ark %s` loads no kind and no MCP code",
    (args) => {
      const files = resolvedBy(ARK, args);
      noMcp(files);
      expect(holding(files, "function issuesCli(")).toEqual([]);
      expect(holding(files, "function adrCli(")).toEqual([]);
    },
  );

  it.each([
    [["help", "mcp"]],
    [["mcp", "--help"]],
    [["mcp", "-h"]],
    [["mcp", "--version"]],
  ] as const)("`ark %s` loads no kind and no MCP code", (args) => {
    const files = resolvedBy(ARK, args);
    noMcp(files);
    expect(holding(files, "function issuesCli(")).toEqual([]);
    expect(holding(files, "function adrCli(")).toEqual([]);
  });

  it.each([[["show", "--help"]], [["help", "show"]]] as const)(
    "`ark %s` loads no kind and no MCP code",
    (args) => {
      const files = resolvedBy(ARK, args);
      noMcp(files);
      expect(holding(files, "function issuesCli(")).toEqual([]);
      expect(holding(files, "function adrCli(")).toEqual([]);
      expect(holding(files, "function showDecision(")).toEqual([]);
      expect(holding(files, "function showIssue(")).toEqual([]);
    },
  );

  it("`ark adr --version` loads adr's CLI, no issues code and no MCP code", () => {
    const files = resolvedBy(ARK, ["adr", "--version"]);
    noMcp(files);
    expect(holding(files, "function adrCli(").length).toBeGreaterThan(0);
    expect(holding(files, "function issuesCli(")).toEqual([]);
    expect(files.filter((f) => /issues/.test(f.slice(f.lastIndexOf("/"))))).toEqual([]);
  });

  it("`ark issues --version` loads issues' CLI, no adr CLI code and no MCP code", () => {
    const files = resolvedBy(ARK, ["issues", "--version"]);
    noMcp(files);
    expect(holding(files, "function issuesCli(").length).toBeGreaterThan(0);
    expect(holding(files, "function adrCli(")).toEqual([]);
    expect(files).not.toContain(realpathSync(ADR));
  });
});
