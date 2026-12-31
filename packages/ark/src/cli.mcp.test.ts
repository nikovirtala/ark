import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runArk } from "./cli/dispatch.js";

// What `ark mcp` does on the command line before it serves: help, the options it refuses, and the
// note to a person who started it by hand. Serving is tested in src/mcp/.
const ARK = fileURLToPath(new URL("../dist/ark.js", import.meta.url));
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

function ark(...args: string[]) {
  if (!existsSync(ARK)) throw new Error(`${ARK} is missing; run \`pnpm build\` first`);
  const r = spawnSync(process.execPath, [ARK, ...args], { encoding: "utf8", stdio: "pipe" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const HELP = ark("help", "mcp").stdout;

describe("ark mcp help", () => {
  it("prints its own help with `ark help mcp`, and names it in `ark --help`", () => {
    expect(HELP).toContain("Usage: ark mcp");
    expect(HELP).toContain("A repository with no kind exits 2.");
    expect(HELP).toContain("ARK_REGISTRY_URL");
    expect(HELP).toContain("`off`");
    expect(ark("--help").stdout).toMatch(/^ {2}mcp {2,}serve every kind/m);
  });

  it.each([
    [["mcp", "--help"]],
    [["mcp", "-h"]],
    [["--help", "mcp"]],
    [["help", "mcp"]],
    [["help", "--json", "mcp"]],
  ] as const)("prints help and exits 0 for `ark %s`, without starting the server", (args) => {
    // `--help` before the command is ark's own help, which names mcp.
    const r = ark(...args);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    expect(r.stdout).toContain(args[0] === "--help" ? "Usage: ark [global options]" : HELP);
  });

  it("prints the version with `ark mcp --version` and `-V`", () => {
    for (const flag of ["--version", "-V"]) {
      expect(ark("mcp", flag)).toEqual({ status: 0, stdout: `${version}\n`, stderr: "" });
    }
  });

  it("exits 2 for an argument after `ark help mcp`", () => {
    const r = ark("help", "mcp", "list");
    expect(r.status).toBe(2);
    expect(r.stderr).toBe('ark: error: unexpected argument "list"; mcp has no subcommands\n');
  });
});

describe("ark mcp refusals", () => {
  const JSON_MESSAGE = "ark mcp speaks JSON-RPC on stdout; it takes no --json";

  it.each([[["mcp", "--json"]], [["--json", "mcp"]]] as const)(
    "refuses --json in `ark %s`, with an ark-error/v1 document on stdout",
    (args) => {
      const r = ark(...args);
      expect(r.status).toBe(2);
      expect(r.stderr).toBe(`ark: error: ${JSON_MESSAGE}\n`);
      expect(JSON.parse(r.stdout)).toEqual({
        format: "ark-error/v1",
        error: { code: "usage", message: JSON_MESSAGE },
      });
    },
  );

  it.each([
    [["mcp", "--ref", "main"], "--ref"],
    [["mcp", "--ref=main"], "--ref"],
    [["--ref", "main", "mcp"], "--ref"],
    [["mcp", "--root", "docs/adr"], "--root"],
    [["mcp", "--root=docs/adr"], "--root"],
    [["--root", "docs/adr", "mcp"], "--root"],
  ] as const)("refuses `ark %s` with exit 2, naming %s", (args, flag) => {
    const r = ark(...args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain(`ark: error: ark mcp does not take ${flag}`);
    if (flag === "--root") expect(r.stderr).toContain("[log] root in <kind>.toml");
  });

  it.each([
    [["mcp", "--bogus"], 'unknown option "--bogus" for ark mcp'],
    [["mcp", "-x"], 'unknown option "-x" for ark mcp'],
    [["mcp", "extra"], 'unexpected argument "extra"; ark mcp takes none'],
    [["mcp", "--", "extra"], 'unknown option "--" for ark mcp'],
  ] as const)("refuses `ark %s` with exit 2", (args, message) => {
    const r = ark(...args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toBe(`ark: error: ${message}\n`);
  });

  it("exits 2 without a value for --ref or --root", () => {
    for (const args of [
      ["mcp", "--ref"],
      ["mcp", "--root"],
    ]) {
      expect(ark(...args).status, args.join(" ")).toBe(2);
    }
  });
});

describe("ark mcp started by hand", () => {
  it("tells a person on a terminal to start it from an MCP client, then goes on to the repository", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "ark-mcp-tty-")));
    try {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runArk(
        {
          argv: ["mcp"],
          cwd: dir,
          env: { PATH: process.env.PATH },
          stdout: { write: (s) => void out.push(s) },
          stderr: { write: (s) => void err.push(s) },
          interactive: true,
          stdoutIsTTY: true,
        },
        version,
      );
      // `dir` is no repository, so it stops there; the note comes first.
      expect(code).toBe(2);
      expect(out).toEqual([]);
      expect(err[0]).toBe(
        "ark: ark mcp speaks MCP on stdin and stdout; start it from an MCP client\n",
      );
      expect(err[1]).toMatch(/^ark: error: not a git repository/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("stays quiet when it isn't interactive", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "ark-mcp-pipe-")));
    try {
      const err: string[] = [];
      await runArk(
        {
          argv: ["mcp"],
          cwd: dir,
          env: { PATH: process.env.PATH },
          stdout: { write: () => {} },
          stderr: { write: (s) => void err.push(s) },
          interactive: false,
          stdoutIsTTY: false,
        },
        version,
      );
      expect(err.join("")).not.toContain("start it from an MCP client");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
