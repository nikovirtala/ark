import { type CliIO, runCli, type ToolCli, UsageError } from "@nikovirtala/ledger/cli";

/**
 * A kind's command line: `ark <name> …` and the binary `<name>` run the same `ToolCli`. `load`
 * imports the kind's CLI module only when that kind is named, so `ark adr …` never loads issues'
 * code, `ark issues …` never loads adr's CLI, and neither loads MCP code (which each kind's
 * `mcp` command imports itself, when it runs).
 */
export interface KindCommand {
  readonly name: string;
  /** One line, for `ark --help`. */
  readonly summary: string;
  readonly load: (version: string) => Promise<ToolCli>;
}

/** The kinds `ark` runs. A new kind is a new entry; nothing else in this file names a kind. */
export const KIND_COMMANDS: readonly KindCommand[] = [
  {
    name: "adr",
    summary: "architecture decision records",
    load: async (version) => (await import("../kinds/adr/cli/commands.js")).adrCli(version),
  },
  {
    name: "issues",
    summary: "issue tracking",
    load: async (version) => (await import("../kinds/issues/cli/commands.js")).issuesCli(version),
  },
];

/** Flags that stand before the command and take a value, as in ledger's `splitAtCommand`. */
const VALUED = new Set(["--root", "--ref"]);
/** The global flags of every kind's CLI (ledger's `GLOBAL_OPTIONS`) that may stand before `ark`'s command. */
const GLOBALS = new Set(["--json", "-h", "--help", "-V", "--version"]);

function table(rows: readonly (readonly [string, string])[]): string {
  const width = Math.max(...rows.map(([a]) => a.length));
  return rows.map(([a, b]) => `  ${a.padEnd(width)}  ${b}`.trimEnd()).join("\n");
}

/** What `ark --help` prints. */
export function arkHelp(): string {
  return [
    "Usage: ark [global options] <command> [options]",
    "",
    "ark's tools in one command. `ark adr …` and `ark issues …` run the tools `adr` and `issues`.",
    "",
    "Commands:",
    table([
      ...KIND_COMMANDS.map((k) => [`${k.name} [args]`, `run ${k.name}: ${k.summary}`] as const),
      ["help [command]", "show help for a command"],
    ]),
    "",
    "Global options:",
    table([
      ["--json", "print one JSON document on stdout"],
      ["--root <dir>", "the log directory, passed to the command"],
      ["--ref <ref>", "read the log as of a git ref, passed to the command"],
      ["-h, --help", "show help"],
      ["-V, --version", "print the version"],
    ]),
    "",
  ].join("\n");
}

/** `adr, issues and help`: what exists, for an error message. */
function commandNames(): string {
  return `${KIND_COMMANDS.map((k) => k.name).join(", ")} and help`;
}

/**
 * Splits `argv` at the first token that isn't a flag, skipping the values of `--root` and `--ref`
 * (ledger's rule). `unknown` is the first flag before it that no CLI of ours takes, and `dangling`
 * the first `--root` or `--ref` that is the last token and so has no value.
 */
function split(argv: readonly string[]): {
  readonly before: readonly string[];
  readonly command: string | null;
  readonly after: readonly string[];
  readonly unknown: string | null;
  readonly dangling: string | null;
} {
  let unknown: string | null = null;
  let dangling: string | null = null;
  let i = 0;
  while (i < argv.length) {
    const token = argv[i] ?? "";
    if (token === "--") break;
    if (token === "-" || !token.startsWith("-")) {
      return {
        before: argv.slice(0, i),
        command: token,
        after: argv.slice(i + 1),
        unknown,
        dangling,
      };
    }
    const flag = token.split("=")[0] ?? token;
    if (!GLOBALS.has(flag) && !VALUED.has(flag)) unknown ??= token;
    if (VALUED.has(token) && i + 1 >= argv.length) dangling ??= token;
    i += VALUED.has(token) ? 2 : 1;
  }
  return { before: argv, command: null, after: [], unknown, dangling };
}

/** The index of the first token of `tokens` that isn't a flag or a flag's value, or -1; and a `--root` or `--ref` without its value. */
function firstPositional(tokens: readonly string[]): { at: number; dangling: string | null } {
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i] ?? "";
    if (token === "--") break;
    if (token === "-" || !token.startsWith("-")) return { at: i, dangling: null };
    if (VALUED.has(token) && i + 1 >= tokens.length) return { at: -1, dangling: token };
    i += VALUED.has(token) ? 2 : 1;
  }
  return { at: -1, dangling: null };
}

function fail(io: CliIO, e: unknown, json: boolean): 2 {
  const message = e instanceof Error ? e.message : String(e);
  const code = e instanceof UsageError ? e.code : "internal";
  io.stderr.write(`ark: ${code === "usage" ? "error" : "internal error"}: ${message}\n`);
  if (json) {
    const doc = { format: "ark-error/v1", error: { code, message } };
    io.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
  }
  return 2;
}

/**
 * Runs `ark`: `ark <kind> [args…]` runs that kind's CLI with `args`, and flags before the kind
 * (`ark --json adr list`) go to it too, in front of `args`, as `runCli` takes them anywhere. The
 * rest is `ark`'s own: help (alone, `-h`, `--help`, `help [kind [command]]`), `--version`, and exit
 * 2 naming the commands for anything else. Never throws.
 */
export async function runArk(io: CliIO, version: string): Promise<0 | 1 | 2> {
  const argv = io.argv;
  const json = argv
    .slice(0, argv.indexOf("--") < 0 ? argv.length : argv.indexOf("--"))
    .includes("--json");
  const { before, command, after, unknown, dangling } = split(argv);
  try {
    if (unknown !== null) {
      throw new UsageError(
        `unknown option ${JSON.stringify(unknown)}; the commands are ${commandNames()}`,
      );
    }
    if (dangling !== null) {
      throw new UsageError(`${dangling} needs a value; the commands are ${commandNames()}`);
    }
    const flagsOf = (names: readonly string[]) => before.some((t) => names.includes(t));
    if (command === null) {
      if (argv.includes("--"))
        throw new UsageError(`missing command; the commands are ${commandNames()}`);
      if (flagsOf(["-V", "--version"])) {
        io.stdout.write(`${version}\n`);
        return 0;
      }
      io.stdout.write(arkHelp());
      return 0;
    }
    // An unknown command is an error before any `--help` or `--version` before it takes effect.
    if (command !== "help" && !KIND_COMMANDS.some((k) => k.name === command)) {
      throw new UsageError(
        `unknown command ${JSON.stringify(command)}; the commands are ${commandNames()}`,
      );
    }
    if (flagsOf(["-V", "--version"])) {
      io.stdout.write(`${version}\n`);
      return 0;
    }
    if (flagsOf(["-h", "--help"])) {
      io.stdout.write(arkHelp());
      return 0;
    }
    const rest = (kind: KindCommand, args: readonly string[]) =>
      kind.load(version).then((tool) => runCli(tool, { ...io, argv: args }));
    if (command === "help") {
      // `ark help [flags] <kind> [command]`: the kind's own `help [command]`, flags kept.
      const { at, dangling: missing } = firstPositional(after);
      if (missing !== null) {
        throw new UsageError(`${missing} needs a value; the commands are ${commandNames()}`);
      }
      const name = after[at];
      if (name === undefined) {
        io.stdout.write(arkHelp());
        return 0;
      }
      const kind = KIND_COMMANDS.find((k) => k.name === name);
      if (kind === undefined) {
        throw new UsageError(
          `unknown command ${JSON.stringify(name)}; the commands are ${commandNames()}`,
        );
      }
      return await rest(kind, ["help", ...before, ...after.filter((_, i) => i !== at)]);
    }
    const kind = KIND_COMMANDS.find((k) => k.name === command);
    if (kind === undefined) {
      throw new UsageError(
        `unknown command ${JSON.stringify(command)}; the commands are ${commandNames()}`,
      );
    }
    return await rest(kind, [...before, ...after]);
  } catch (e) {
    return fail(io, e, json);
  }
}
