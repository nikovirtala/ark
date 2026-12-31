import type {
  AnyKind,
  JsonValue,
  KindLog,
  PreCommitHookResult,
  RefContext,
  RelationSource,
  StateHeader,
  ToolHooksJson,
} from "@nikovirtala/ledger";
import type {
  CliIO,
  GlobalFlags,
  IndexCommandOptions,
  SourcesCommandOptions,
  ToolCli,
  VerifyCommandOptions,
} from "@nikovirtala/ledger/cli";
import type { McpKindSpec } from "@nikovirtala/ledger/mcp";
import type { RecordLogEntry } from "./shared/record.js";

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

/** What a kind's log is read with to resolve a ref into one of its records. */
export interface KindRefOptions {
  readonly cwd: string;
  /** Goes to git only. */
  readonly env: NodeJS.ProcessEnv;
  /** `--root`: the log directory, else the kind's own rule (config, then its default root). */
  readonly root?: string | null;
  /** `--ref`: read the log as of a git ref, else the working tree. */
  readonly ref?: string | null;
}

/** What one record's show document is read with (`show`'s `--history`, `--comments` and `--commits`). */
export interface KindShowOptions {
  readonly history: boolean;
  /** Leaves the comments out when `false`; a kind with none ignores it. */
  readonly comments: boolean;
  /** Lists the commits that touched the record; a kind that doesn't track them ignores it. */
  readonly commits: boolean;
}

/** One record as its kind shows it: the kind's own document, and what the shared header takes of it. */
export interface KindShow {
  /** What `<kind> show <record> --json` prints for the record, unchanged. */
  readonly data: JsonValue;
  readonly title: string;
  /** The record's state or status, as the kind words it. */
  readonly state: string;
  /** The globs that scope the record; `[]` for a kind without scope. */
  readonly scope: readonly string[];
  readonly header: StateHeader;
  /** What `<kind> show <record>` prints, which leads with the rendered `header`. */
  readonly text: string;
}

/** One log of a kind, read once for a shared verb: its folded records, and how to show one. */
export interface KindRead {
  /** The folded log with its numbering, for ledger's `resolveRelations`. */
  readonly log: KindLog;
  /** The `[[sources]]` the read holds, for `resolveRelations`; `null` when it read none. */
  readonly sources: ReadonlyMap<string, RelationSource> | null;
  /** What the kind's ref resolvers read. */
  readonly context: RefContext;
  /** This log's entry in an `ark-record/v1` document, with the findings of the records `shown`. */
  entry(shown: ReadonlySet<string>): RecordLogEntry;
  /** The record `id` of this log (as `resolveRef` gave it), shown as the kind's own show command does. */
  show(id: string, o: KindShowOptions): Promise<KindShow>;
}

// What the suite commands (`ark verify`, `index`, `sources`, `hooks`) ask of a kind. Each is the
// function the kind's own command runs (`adr verify` and `ark verify` open the log the same way),
// so a kind behaves the same through its name and through `ark`.

/** Opens the kind's log for `verify` and says how to check it (ledger's `verifyCommand` option). */
export type KindVerify = VerifyCommandOptions["open"];
/** Opens the kind's log for `index` (ledger's `indexCommand` option). */
export type KindIndex = IndexCommandOptions["open"];
/** Opens the kind's config for `sources fetch` (ledger's `sourcesCommand` option). */
export type KindSources = SourcesCommandOptions["open"];
/** `hooks run pre-commit` for the kind: opens its logs and runs the hook's steps. */
export type KindPreCommit = (ctx: {
  readonly io: CliIO;
  readonly flags: GlobalFlags;
}) => Promise<PreCommitHookResult>;
/** `hooks trailers <message-file>` for the kind, on an absolute path: its document and notes. */
export type KindTrailers = (
  ctx: { readonly io: CliIO; readonly flags: GlobalFlags },
  messageFile: string,
) => Promise<{ readonly doc: ToolHooksJson; readonly notes: readonly string[] }>;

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
  /** The kind's definition, which declares its ref forms (ARK-54), imported when it is needed. */
  loadKind(): Promise<AnyKind>;
  /** What the kind's resolvers read: its subjects and numbers, from its log as `o` says. */
  loadRefContext(o: KindRefOptions): Promise<RefContext>;
  /**
   * The kind's log as `o` says, read once, for the shared verbs (ADR-0035): what `resolveRelations`
   * follows, and the kind's show document for a record. Loads no MCP code.
   */
  readLog(o: KindRefOptions): Promise<KindRead>;
  /** The kind's command line, imported when the kind is named. Loads no MCP code. */
  loadCli(version: string): Promise<ToolCli>;
  /** The kind's part of the MCP server, imported when the server is built. */
  loadMcpSpec(o: KindMcpOptions): Promise<KindMcpSpec>;
  /** What `ark verify` runs for the kind. Each of these five loads the kind's code when called. */
  loadVerify(): Promise<KindVerify>;
  /** What `ark index` runs for the kind. */
  loadIndex(): Promise<KindIndex>;
  /** What `ark sources fetch` reads of the kind. */
  loadSources(): Promise<KindSources>;
  /** The kind's step of `ark hooks run pre-commit`. */
  loadPreCommit(): Promise<KindPreCommit>;
  /** The kind's step of `ark hooks trailers`. */
  loadTrailers(): Promise<KindTrailers>;
}

/** The kinds `ark` runs, in the order `--help`, the server's instructions and its tools list them. */
export const KINDS: readonly KindEntry[] = [
  {
    name: "adr",
    summary: "architecture decision records",
    defaultRoot: "docs/adr",
    configFile: "adr.toml",
    initCommand: "ark adr init",
    loadKind: async () => (await import("./kinds/adr/kind.js")).adrKind,
    loadRefContext: async (o) => {
      const { openDecisionLog, readDecisions } = await import("./kinds/adr/log.js");
      const { refContextOf } = await import("@nikovirtala/ledger");
      const log = await openDecisionLog({
        cwd: o.cwd,
        root: o.root ?? null,
        ref: o.ref ?? null,
        gitOptions: { env: o.env },
      });
      const read = await readDecisions(log);
      return refContextOf(read.folded, read.numbering);
    },
    readLog: async (o) => {
      const { openDecisionLog, readDecisions, numberingNote } = await import("./kinds/adr/log.js");
      const { showDecision, numberingJson } = await import("./kinds/adr/views.js");
      const { showText } = await import("./kinds/adr/cli/text.js");
      const { readDecisionSources } = await import("./kinds/adr/sources.js");
      const { refContextOf } = await import("@nikovirtala/ledger");
      const log = await openDecisionLog({
        cwd: o.cwd,
        root: o.root ?? null,
        ref: o.ref ?? null,
        gitOptions: { env: o.env },
      });
      const read = await readDecisions(log);
      // The cached `kind = "adr"` sources, never the network, as ledger's relation layer reads them.
      const cached = await readDecisionSources(log, { fetch: "cache" });
      const sources = new Map<string, RelationSource>();
      // `ForeignDecision` doesn't name `effective`, but `readDecisionSources` keeps it in each one.
      for (const [name, s] of cached.logs) {
        sources.set(name, {
          kind: "adr",
          subjects: s.subjects as RelationSource["subjects"],
        });
      }
      const display = (id: string) => read.projection.views.get(id)?.display ?? id;
      return {
        log: { kind: read.folded.kind, log: read.folded, numbering: read.numbering },
        sources,
        context: refContextOf(read.folded, read.numbering),
        entry: (shown) => ({
          kind: "adr",
          root: read.root,
          ref: read.ref,
          commit: read.commit,
          numbering: numberingJson(read),
          source: read.source,
          unreadable: read.projection.unreadable,
          unfoldable: read.projection.unfoldable,
          findings: read.findings.filter((f) => f.subject === null || shown.has(f.subject)),
          notes: [
            ...read.notes,
            ...[numberingNote(read, { unavailable: false })].filter((n) => n !== null),
          ],
        }),
        show: async (id, s) => {
          const doc = await showDecision(read, id, { history: s.history });
          return {
            data: doc as unknown as JsonValue,
            title: doc.decision.title,
            state: doc.decision.status,
            scope: doc.decision.applies_to,
            header: doc.header,
            text: showText(doc, display),
          };
        },
      };
    },
    loadCli: async (version) => (await import("./kinds/adr/cli/commands.js")).adrCli(version),
    loadMcpSpec: async (o) => {
      const { adrMcpSpec } = await import("./kinds/adr/mcp/server.js");
      return adrMcpSpec({ cwd: o.cwd, root: null, env: o.env, serverCommand: o.serverCommand });
    },
    loadVerify: async () => (await import("./kinds/adr/cli/suite.js")).openVerify,
    loadIndex: async () => (await import("./kinds/adr/cli/index-command.js")).openIndex,
    loadSources: async () => (await import("./kinds/adr/cli/suite.js")).openSources,
    loadPreCommit: async () => (await import("./kinds/adr/cli/suite.js")).preCommit,
    loadTrailers: async () => (await import("./kinds/adr/cli/suite.js")).trailers,
  },
  {
    name: "issues",
    summary: "issue tracking",
    defaultRoot: "docs/issues",
    configFile: "issues.toml",
    initCommand: "ark issues init",
    loadKind: async () => (await import("./kinds/issues/kind.js")).issueKind,
    loadRefContext: async (o) => {
      const { openIssueLog, readIssues } = await import("./kinds/issues/log.js");
      const { refContextOf } = await import("@nikovirtala/ledger");
      const log = await openIssueLog({
        cwd: o.cwd,
        root: o.root ?? null,
        ref: o.ref ?? null,
        gitOptions: { env: o.env },
      });
      const read = await readIssues(log);
      return refContextOf(read.folded, read.numbering);
    },
    readLog: async (o) => {
      const { openIssueLog, readIssues } = await import("./kinds/issues/log.js");
      const { showIssue, numberingJson } = await import("./kinds/issues/views.js");
      const { readNotes } = await import("./kinds/issues/log.js");
      const { issueCommits } = await import("./kinds/issues/commits.js");
      const { showText } = await import("./kinds/issues/cli/text.js");
      const { refContextOf } = await import("@nikovirtala/ledger");
      const log = await openIssueLog({
        cwd: o.cwd,
        root: o.root ?? null,
        ref: o.ref ?? null,
        gitOptions: { env: o.env },
      });
      const read = await readIssues(log);
      // The decision log is a log of its own here, so the local `adr` source stands for nothing.
      const sources = new Map<string, RelationSource>();
      for (const [name, s] of read.options.sources ?? []) {
        if (!s.local) sources.set(name, { kind: s.kind, subjects: s.subjects });
      }
      return {
        log: { kind: read.folded.kind, log: read.folded, numbering: read.numbering },
        sources: read.options.sources === null ? null : sources,
        context: refContextOf(read.folded, read.numbering),
        entry: (shown) => ({
          kind: "issues",
          root: read.root,
          ref: read.ref,
          commit: read.commit,
          numbering: numberingJson(read),
          source: read.source,
          unreadable: read.projection.unreadable,
          unfoldable: read.projection.unfoldable,
          findings: read.findings.filter((f) => f.subject === null || shown.has(f.subject)),
          notes: readNotes(read),
        }),
        show: async (id, s) => {
          const doc = showIssue(read, id, {
            history: s.history,
            comments: s.comments,
            commits: s.commits ? await issueCommits(log, id) : null,
          });
          return {
            data: doc as unknown as JsonValue,
            title: doc.issue.title,
            state: doc.issue.state,
            scope: doc.issue.applies_to,
            header: doc.header,
            text: showText(doc),
          };
        },
      };
    },
    loadCli: async (version) => (await import("./kinds/issues/cli/commands.js")).issuesCli(version),
    loadMcpSpec: async (o) => {
      const { issuesMcpSpec } = await import("./kinds/issues/mcp/server.js");
      return issuesMcpSpec({ cwd: o.cwd, root: null, env: o.env, serverCommand: o.serverCommand });
    },
    loadVerify: async () => (await import("./kinds/issues/cli/suite.js")).openVerify,
    loadIndex: async () => (await import("./kinds/issues/cli/index-command.js")).openIndex,
    loadSources: async () => (await import("./kinds/issues/cli/suite.js")).openSources,
    loadPreCommit: async () => (await import("./kinds/issues/cli/suite.js")).preCommit,
    loadTrailers: async () => (await import("./kinds/issues/cli/suite.js")).trailers,
  },
];

/** The kind named `name`, or `undefined`. */
export const kindNamed = (name: string): KindEntry | undefined =>
  KINDS.find((k) => k.name === name);
