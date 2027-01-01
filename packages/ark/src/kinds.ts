import type {
  AnyKind,
  Finding,
  JsonValue,
  KindLog,
  PreCommitHookResult,
  RefContext,
  RelationSource,
  ScopeVia,
  StateHeader,
  ToolHooksJson,
  UnresolvedAnchor,
} from "@nikovirtala/ledger";
import type {
  CliIO,
  GlobalFlags,
  IndexCommandOptions,
  Outcome,
  SourcesCommandOptions,
  ToolCli,
  VerifyCommandOptions,
} from "@nikovirtala/ledger/cli";
import type { McpContext, McpKindSpec, McpToolResult } from "@nikovirtala/ledger/mcp";
import type { DecisionsRead } from "./kinds/adr/log.js";
import type { IssuesRead } from "./kinds/issues/log.js";
import type { FilterValues, KindListing } from "./shared/filters.js";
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

/** What `list` asks of one kind's log. */
export interface KindListRequest {
  /** `--source`: list that cached `[[sources]]` log instead of the repository's own; `null` for the own. */
  readonly source: string | null;
  /** `--since`: the revision; lists the records that changed since it, by the kind's own rules. */
  readonly since: string | null;
  /** The kind's declared filters that the call gave, with `me` already replaced by an address. */
  readonly filters: FilterValues;
  /** The address of the person acted for, for the kind's `--since` rule; `null` when it has none. */
  readonly me: string | null;
}

/** One record as the kind's own list gives it. */
export interface KindListed {
  readonly id: string;
  /** `ADR-0012`, `?12`, or the id. */
  readonly display: string;
  readonly title: string;
  readonly state: string;
  readonly scope: readonly string[];
  /** The state header's warning, or `null`. */
  readonly warning: string | null;
  /** What the kind's own list command returns for the record, unchanged. */
  readonly data: JsonValue;
  /** The record's row in the kind's own list text. */
  readonly row: string;
  /** With `since`: the types of the events that brought the record into the list; else `[]`. */
  readonly events: readonly string[];
}

/** What `list` reads of one log: the records in the kind's own list order, in every state. */
export interface KindListResult {
  /** This log's entry in an `ark-record/v1` document, with the findings of the records `shown`. */
  entry(shown: ReadonlySet<string>): RecordLogEntry;
  /** Every record that the kind's filters and `since` leave, whatever its state. */
  readonly records: readonly KindListed[];
  /** With `since`: the revision asked for and the commit it is. */
  readonly since: { readonly rev: string; readonly commit: string } | null;
}

/** What `for` is asked of one kind's log. */
export interface KindForOptions {
  readonly paths: readonly string[];
  /** Paths are relative to it. */
  readonly cwd: string;
  /** Includes what isn't active, where the kind's own `for` has such an option (`issues for --all`). */
  readonly all: boolean;
}

/** One record that governs a path, as its kind's own `for` lists it. */
export interface KindForRecord {
  readonly id: string;
  readonly display: string;
  readonly title: string;
  readonly state: string;
  /** The globs that scope the record; `[]` for a kind without scope. */
  readonly scope: readonly string[];
  readonly header: StateHeader;
  /** The kind's own entry of `<kind> for --json`, unchanged. */
  readonly data: JsonValue;
  /** The globs that matched, then the anchor lines. */
  readonly via: readonly ScopeVia[];
}

/** One path's lookup in one kind. */
export interface KindForPath {
  /** Repo-relative POSIX path. */
  readonly path: string;
  /** In the index, or in the `--ref` tree. */
  readonly tracked: boolean;
  /** In the order the kind's own `for` lists them. */
  readonly records: readonly KindForRecord[];
  /** Anchors that name no record of this log. */
  readonly unresolved: readonly UnresolvedAnchor[];
}

/** What a kind's own `for` finds, one entry for each path asked, in order. */
export interface KindFor {
  /** The word an anchor starts with (`adr`, `issue`). */
  readonly keyword: string;
  readonly paths: readonly KindForPath[];
}

/** One template of a kind's templates document. */
export interface KindTemplate {
  readonly name: string;
  readonly version: number;
  readonly source: "repo" | "builtin";
  readonly path: string | null;
  readonly sections: readonly {
    readonly id: string;
    readonly heading: string;
    readonly required: boolean;
    readonly guidance: string | null;
  }[];
}

/** A kind's templates: its own document, and what a text lists of it. */
export interface KindTemplates {
  /** What the kind's templates tool returns (`adr-templates/v1`), unchanged. */
  readonly data: JsonValue;
  /** `[log] default_template`. */
  readonly default: string;
  readonly templates: readonly KindTemplate[];
  /** Why a repo template is left out. */
  readonly findings: readonly Finding[];
  readonly notes: readonly string[];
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
  /** The `[[sources]]` names that `list --source` can read of this kind. */
  readonly listable: readonly string[];
  /**
   * The records of the log, or of the cached `[[sources]]` log `o.source`, as the kind's own list
   * command orders them, in every state: the shared verb chooses the states (ARK-34, ARK-47).
   */
  list(o: KindListRequest): Promise<KindListResult>;
  /** The record `id` of this log (as `resolveRef` gave it), shown as the kind's own show command does. */
  show(id: string, o: KindShowOptions): Promise<KindShow>;
  /** The records that govern `o.paths`, by the kind's own rule (what `<kind> for` lists). */
  forPaths(o: KindForOptions): Promise<KindFor>;
  /** The templates a new record of the kind can use. */
  templates(): Promise<KindTemplates>;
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

/** The verbs that write a link through the kind the link starts at. */
export type KindLinkVerb = "link" | "unlink";

/**
 * What `ark link` and `ark unlink` hand to the starting kind's own command, once the shared verb
 * has checked the relation and resolved the target (ARK-7, ARK-13).
 */
export interface KindLinkCliInput {
  readonly io: CliIO;
  readonly flags: GlobalFlags;
  /**
   * The options as `runCli` parsed them, passed on as the same object (`commitChoice` keys its
   * hints on it): `--rel`, `--commit`, `--no-commit` and `-m`.
   */
  readonly values: Readonly<Record<string, unknown>>;
  /** The starting record, as its id. */
  readonly id: string;
  /** The target in the form the kind's writer takes: an id of its own log, `adr:<id>`, or `<source>:<id>`. */
  readonly to: string;
}

/** What `ark_link` and `ark_unlink` hand to the starting kind's write, as `adr_link` and `issues_link` did. */
export interface KindLinkMcpInput {
  readonly cwd: string;
  /** Goes to git only; never carries `ARK_AGENT` or `ARK_ON_BEHALF_OF` (ARK-31). */
  readonly env: NodeJS.ProcessEnv;
  readonly id: string;
  readonly to: string;
  /** The target as the caller wrote it, which a tool's text names when the record it is has no display. */
  readonly given: string;
  /** The relation; `null` for an unlink that leaves the kind to pick the only one. */
  readonly rel: string | null;
  /** Names the caller (`mcpAttribution`); `[policy] auto_commit` decides whether the write commits. */
  readonly ctx: McpContext;
  /** The tool the text names in a refusal, `ark_link` or `ark_unlink`. */
  readonly tool: string;
}

export interface KindEntry extends KindListing {
  /**
   * `adr`, `issues`: the command `ark <name>` and the prefix of the kind's tools. With `states`,
   * `activeStates` and `filters` (plain data, checked against the kind's own definition by
   * kinds.test.ts) it is what `list` declares for the kind, so reading it loads no kind.
   */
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
  /**
   * Writes a link from a record of this kind with the kind's own `link` or `unlink` command, and
   * returns what that command returns: its write document, its text, its exit code. The shared
   * verb has resolved the target, so this asks nothing of other kinds. Rejects `unlink` for a kind
   * with no event that removes a link.
   */
  writeLinkCli(verb: KindLinkVerb, o: KindLinkCliInput): Promise<Outcome>;
  /** The same for a tool: the kind's write document and text, recorded as the MCP client's agent. */
  writeLinkMcp(verb: KindLinkVerb, o: KindLinkMcpInput): Promise<McpToolResult>;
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
    states: ["proposed", "accepted", "rejected", "withdrawn", "deprecated", "superseded"],
    activeStates: ["proposed", "accepted"],
    filters: [],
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
      const { openDecisionLog, readDecisions, numberingNote, changedSince } = await import(
        "./kinds/adr/log.js"
      );
      const { showDecision, numberingJson, listDecisions, stateHeader } = await import(
        "./kinds/adr/views.js"
      );
      const { showText, listText } = await import("./kinds/adr/cli/text.js");
      const { readDecisionSources, readSourceDecisions, decisionSourceConfigs } = await import(
        "./kinds/adr/sources.js"
      );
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
      const displayIn = (r: DecisionsRead) => (id: string) =>
        r.projection.views.get(id)?.display ?? id;
      const display = displayIn(read);
      const entryOf =
        (r: DecisionsRead) =>
        (shown: ReadonlySet<string>): RecordLogEntry => ({
          kind: "adr",
          root: r.root,
          ref: r.ref,
          commit: r.commit,
          numbering: numberingJson(r),
          source: r.source,
          unreadable: r.projection.unreadable,
          unfoldable: r.projection.unfoldable,
          findings: r.findings.filter((f) => f.subject === null || shown.has(f.subject)),
          notes: [
            ...r.notes,
            ...[numberingNote(r, { unavailable: false })].filter((n) => n !== null),
          ],
        });
      return {
        log: { kind: read.folded.kind, log: read.folded, numbering: read.numbering },
        sources,
        context: refContextOf(read.folded, read.numbering),
        entry: entryOf(read),
        listable: decisionSourceConfigs(log).sources.map((c) => c.name),
        list: async (l) => {
          // `adr list`'s own listing, in every status and in its own order; `--since` keeps the
          // decisions with an event file added since the revision, as `adr list --since` does.
          const since = l.since === null ? null : await changedSince(log, l.since);
          const r = l.source === null ? read : await readSourceDecisions(log, l.source);
          const doc = listDecisions(r, { since });
          const rows = doc.decisions.length === 0 ? [] : listText(doc, displayIn(r)).split("\n");
          return {
            entry: entryOf(r),
            records: doc.decisions.map((v, i) => ({
              id: v.id,
              display: v.display,
              title: v.title,
              state: v.status,
              scope: v.applies_to,
              warning: stateHeader(v, r).warning,
              data: v as unknown as JsonValue,
              row: rows[i] ?? "",
              events: [
                ...new Set(
                  (since?.events ?? []).filter((e) => e.subject === v.id).map((e) => e.type),
                ),
              ],
            })),
            since: since === null ? null : { rev: since.rev, commit: since.commit },
          };
        },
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
        forPaths: async (f) => {
          const { decisionsFor } = await import("./kinds/adr/scope.js");
          const { stateHeader } = await import("./kinds/adr/views.js");
          const doc = await decisionsFor(read, log, { paths: f.paths, cwd: f.cwd });
          return {
            keyword: read.adr.anchorKeyword,
            paths: doc.paths.map((p) => ({
              path: p.path,
              tracked: p.tracked,
              unresolved: p.unresolved,
              records: p.decisions.map((d) => {
                const view = read.projection.views.get(d.id);
                if (view === undefined) throw new Error(`adr for: no decision ${d.id}`);
                return {
                  id: d.id,
                  display: d.display,
                  title: d.title,
                  state: d.status,
                  scope: view.applies_to,
                  header: stateHeader(view, read),
                  data: d as unknown as JsonValue,
                  via: d.via,
                };
              }),
            })),
          };
        },
        templates: async () => {
          const { listTemplates } = await import("./kinds/adr/templates/list.js");
          const doc = await listTemplates(read);
          return {
            data: doc as unknown as JsonValue,
            default: doc.default,
            templates: doc.templates,
            findings: doc.findings,
            notes: doc.notes,
          };
        },
      };
    },
    loadCli: async (version) => (await import("./kinds/adr/cli/commands.js")).adrCli(version),
    loadMcpSpec: async (o) => {
      const { adrMcpSpec } = await import("./kinds/adr/mcp/server.js");
      return adrMcpSpec({ cwd: o.cwd, root: null, env: o.env, serverCommand: o.serverCommand });
    },
    writeLinkCli: async (verb, o) => {
      if (verb === "unlink") throw new Error("adr has no event that removes a link");
      const { linkCommand } = await import("./kinds/adr/cli/link.js");
      return linkCommand.run({
        io: o.io,
        flags: o.flags,
        values: o.values,
        positionals: [o.id, o.to],
      });
    },
    writeLinkMcp: async (verb, o) => {
      if (verb === "unlink") throw new Error("adr has no event that removes a link");
      return (await import("./kinds/adr/mcp/link.js")).linkThroughAdr(o);
    },
    loadVerify: async () => (await import("./kinds/adr/cli/suite.js")).openVerify,
    loadIndex: async () => (await import("./kinds/adr/cli/index-command.js")).openIndex,
    loadSources: async () => (await import("./kinds/adr/cli/suite.js")).openSources,
    loadPreCommit: async () => (await import("./kinds/adr/cli/suite.js")).preCommit,
    loadTrailers: async () => (await import("./kinds/adr/cli/suite.js")).trailers,
  },
  {
    name: "issues",
    states: ["open", "in-progress", "closed"],
    activeStates: ["open", "in-progress"],
    filters: [
      {
        name: "label",
        type: "string-list",
        value: "<label>",
        help: "only issues with this label (repeat to require several)",
        acceptsMe: false,
      },
      {
        name: "assignee",
        type: "string-list",
        value: "<who|me>",
        help: "only issues assigned to <who>; me is the person acted for",
        acceptsMe: true,
      },
    ],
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
      const { openIssueLog, readIssues, readSourceIssues, changedSince, readNotes } = await import(
        "./kinds/issues/log.js"
      );
      const { showIssue, numberingJson, listIssues, stateHeader } = await import(
        "./kinds/issues/views.js"
      );
      const { issueCommits } = await import("./kinds/issues/commits.js");
      const { showText, issueLine } = await import("./kinds/issues/cli/text.js");
      const { refContextOf } = await import("@nikovirtala/ledger");
      const log = await openIssueLog({
        cwd: o.cwd,
        root: o.root ?? null,
        ref: o.ref ?? null,
        gitOptions: { env: o.env },
      });
      const read = await readIssues(log);
      const entryOf =
        (r: IssuesRead) =>
        (shown: ReadonlySet<string>): RecordLogEntry => ({
          kind: "issues",
          root: r.root,
          ref: r.ref,
          commit: r.commit,
          numbering: numberingJson(r),
          source: r.source,
          unreadable: r.projection.unreadable,
          unfoldable: r.projection.unfoldable,
          findings: r.findings.filter((f) => f.subject === null || shown.has(f.subject)),
          notes: readNotes(r),
        });
      // The decision log is a log of its own here, so the local `adr` source stands for nothing.
      const sources = new Map<string, RelationSource>();
      for (const [name, s] of read.options.sources ?? []) {
        if (!s.local) sources.set(name, { kind: s.kind, subjects: s.subjects });
      }
      return {
        log: { kind: read.folded.kind, log: read.folded, numbering: read.numbering },
        sources: read.options.sources === null ? null : sources,
        context: refContextOf(read.folded, read.numbering),
        entry: entryOf(read),
        // Only the `kind = "issues"` entries: a decision log is adr's to list.
        listable: (log.config?.sources ?? []).filter((c) => c.kind === "issues").map((c) => c.name),
        list: async (l) => {
          // `issues list`'s own listing, in every state and in its own order (in progress, open,
          // closed); `--since` keeps what `issues list --since` keeps: closed, reopened, and
          // assigned to `me`.
          const since = l.since === null ? null : await changedSince(log, l.since);
          const r = l.source === null ? read : await readSourceIssues(log, l.source);
          const doc = listIssues(r, {
            all: true,
            assignees: l.filters.assignee ?? [],
            labels: l.filters.label ?? [],
            since,
            me: l.me,
          });
          return {
            entry: entryOf(r),
            records: doc.issues.map((v) => ({
              id: v.id,
              display: v.display,
              title: v.title,
              state: v.state,
              scope: v.applies_to,
              warning: stateHeader(v, r).warning,
              data: v as unknown as JsonValue,
              row: issueLine(v),
              events: [
                ...new Set(
                  (doc.since?.events ?? []).filter((e) => e.subject === v.id).map((e) => e.type),
                ),
              ],
            })),
            since: doc.since === null ? null : { rev: doc.since.rev, commit: doc.since.commit },
          };
        },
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
        forPaths: async (f) => {
          const { issuesFor } = await import("./kinds/issues/scope.js");
          const { stateHeader } = await import("./kinds/issues/views.js");
          const doc = await issuesFor(read, log, { paths: f.paths, cwd: f.cwd, all: f.all });
          return {
            keyword: read.issues.anchorKeyword,
            paths: doc.paths.map((p) => ({
              path: p.path,
              tracked: p.tracked,
              unresolved: p.unresolved,
              records: p.issues.map((i) => {
                const view = read.projection.views.get(i.id);
                if (view === undefined) throw new Error(`issues for: no issue ${i.id}`);
                return {
                  id: i.id,
                  display: i.display,
                  title: i.title,
                  state: i.state,
                  scope: view.applies_to,
                  header: stateHeader(view, read),
                  data: i as unknown as JsonValue,
                  via: i.via,
                };
              }),
            })),
          };
        },
        templates: async () => {
          const { listTemplates } = await import("./kinds/issues/templates/list.js");
          const doc = await listTemplates(read);
          return {
            data: doc as unknown as JsonValue,
            default: doc.default,
            templates: doc.templates,
            findings: doc.findings,
            notes: doc.notes,
          };
        },
      };
    },
    loadCli: async (version) => (await import("./kinds/issues/cli/commands.js")).issuesCli(version),
    loadMcpSpec: async (o) => {
      const { issuesMcpSpec } = await import("./kinds/issues/mcp/server.js");
      return issuesMcpSpec({ cwd: o.cwd, root: null, env: o.env, serverCommand: o.serverCommand });
    },
    writeLinkCli: async (verb, o) => {
      const { linkCommand, unlinkCommand } = await import("./kinds/issues/cli/link.js");
      const command = verb === "link" ? linkCommand : unlinkCommand;
      return command.run({ io: o.io, flags: o.flags, values: o.values, positionals: [o.id, o.to] });
    },
    writeLinkMcp: async (verb, o) =>
      (await import("./kinds/issues/mcp/link.js")).linkThroughIssues(verb, o),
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
