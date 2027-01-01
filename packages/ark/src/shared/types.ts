import type { AnyKind } from "@nikovirtala/ledger";
import type { CliIO } from "@nikovirtala/ledger/cli";
import type { McpTool } from "@nikovirtala/ledger/mcp";

// The contract of a shared verb (ADR-0035): one that takes a record of any kind, whatever kind it
// is. The table in index.ts holds one entry for each, and each entry lives in its own file, so the
// changes that build `show`, `list`, `search`, `for`, `templates`, `link` and `unlink` edit one
// file each and never `cli/dispatch.ts`, `mcp/server.ts` or each other.
//
// This file and the verb files import types from other packages only, and no kind
// (kind-boundaries.test.ts), so reading the table loads no code of a kind, of MCP or of git: a verb's
// `run` and `build` import what they need when they are called.

/** The shared verbs, ARK-7 and ARK-11: a new kind adds none. */
export const SHARED_VERB_NAMES = [
  "show",
  "list",
  "search",
  "for",
  "templates",
  "link",
  "unlink",
] as const;

export type SharedVerbName = (typeof SHARED_VERB_NAMES)[number];

/** A command of `ark` that no kind owns. */
export interface CliCommand {
  readonly name: string;
  /** One line, for `ark --help`. */
  readonly summary: string;
  help(): string;
  /** Runs it with the tokens of the command line besides its name. Loads its code when it runs. */
  run(io: CliIO, version: string, args: readonly string[]): Promise<0 | 1 | 2>;
}

/** What a shared MCP tool is built from, once per connection (ARK-31). */
export interface SharedMcpOptions {
  readonly cwd: string;
  /** Goes to git only; never carries `ARK_AGENT` or `ARK_ON_BEHALF_OF`. */
  readonly env: NodeJS.ProcessEnv;
  /** The version of the server, which the tool reports in documents that carry one. */
  readonly version: string;
}

export interface SharedVerb {
  readonly name: SharedVerbName;
  /** The command `ark <name>`. It is on the CLI, in `--help` and in the error for an unknown command, once `visible`. */
  readonly cli: CliCommand & {
    /** `false` until the verb is built: `ark <name>` is an unknown command, and `--help` doesn't list it. */
    readonly visible: boolean;
  };
  /** The tool `ark_<name>`. It is listed by the server once `visible` (changed with ?148). */
  readonly mcp: {
    readonly name: `ark_${string}`;
    /** `false` until its task lists it: the server serves no such tool. */
    readonly visible: boolean;
    /**
     * Whether the server lists the tool for a repository that has these kinds; `true` when left
     * out. `ark_unlink` says no when no kind has an event that removes a link (ARK-33).
     */
    available?(kinds: readonly AnyKind[]): boolean;
    /** The tool, made when the server for a connection is built. */
    build(o: SharedMcpOptions): McpTool;
  };
}
