import type { ToolCli } from "@nikovirtala/ledger/cli";
import type { McpKindSpec } from "@nikovirtala/ledger/mcp";

// The one list of kinds `ark` runs. A new kind is one entry here; the dispatcher, the server and
// the detection of a repository's kinds read it and name no kind. A file under `src/kinds/<kind>`
// never imports this file (ADR-0036, checked by kind-boundaries.test.ts): the list reaches the
// kinds, not the other way round. This module imports no runtime code at load, so the commands
// that need no kind (`ark --version`) load none; each loader imports its kind's module when
// it is called.

/** What a kind adds to an `ark mcp` server: its part, its instructions and its startup warnings. */
export interface KindMcpSpec {
  readonly spec: McpKindSpec;
  readonly instructions: string;
  /** Each as it is written to the server's stderr, with its newline. */
  readonly warnings: readonly string[];
}

/** What a kind's part of the server is built from. */
export interface KindMcpOptions {
  readonly cwd: string;
  /** Goes to git only; never carries `ARK_AGENT` or `ARK_ON_BEHALF_OF` (ARK-31). */
  readonly env: NodeJS.ProcessEnv;
  /** What a message tells the user to restart, such as `ark mcp`. */
  readonly serverCommand: string;
}

export interface KindEntry {
  /** `adr`, `issues`: the command `ark <name>` and the prefix of the kind's tools. */
  readonly name: string;
  /** One line, for `ark --help`. */
  readonly summary: string;
  /** Where the kind's log is when no config says (`docs/adr`). */
  readonly defaultRoot: string;
  /** The kind's config file, at the repository root or in its log root (`adr.toml`). */
  readonly configFile: string;
  /** The command that starts the kind's log, which a repository without it is told to run. */
  readonly initCommand: string;
  /** The kind's command line, imported when the kind is named. Loads no MCP code. */
  loadCli(version: string): Promise<ToolCli>;
  /** The kind's part of the MCP server, imported when the server is built. */
  loadMcpSpec(o: KindMcpOptions): Promise<KindMcpSpec>;
}

/** The kinds `ark` runs, in the order `--help`, the server's instructions and its tools list them. */
export const KINDS: readonly KindEntry[] = [
  {
    name: "adr",
    summary: "architecture decision records",
    defaultRoot: "docs/adr",
    configFile: "adr.toml",
    initCommand: "ark adr init",
    loadCli: async (version) => (await import("./kinds/adr/cli/commands.js")).adrCli(version),
    loadMcpSpec: async (o) => {
      const { adrMcpSpec } = await import("./kinds/adr/mcp/server.js");
      return adrMcpSpec({ cwd: o.cwd, root: null, env: o.env, serverCommand: o.serverCommand });
    },
  },
  {
    name: "issues",
    summary: "issue tracking",
    defaultRoot: "docs/issues",
    configFile: "issues.toml",
    initCommand: "ark issues init",
    loadCli: async (version) => (await import("./kinds/issues/cli/commands.js")).issuesCli(version),
    loadMcpSpec: async (o) => {
      const { issuesMcpSpec } = await import("./kinds/issues/mcp/server.js");
      return issuesMcpSpec({ cwd: o.cwd, root: null, env: o.env, serverCommand: o.serverCommand });
    },
  },
];

/** The kind named `name`, or `undefined`. */
export const kindNamed = (name: string): KindEntry | undefined =>
  KINDS.find((k) => k.name === name);
