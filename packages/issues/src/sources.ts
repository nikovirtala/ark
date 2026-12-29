import {
  ConfigError,
  type FetchedSource,
  type FoldedLogOf,
  foldLog,
  type KindLog,
  type LogSnapshot,
  loadLog,
  type Numbering,
  type NumberingKeys,
  numberToolLog,
  openToolLog,
  parseNumberingKeys,
  projectLog,
  readSourceSubjects,
  readSources,
  type SourceStatus,
  type SourceSubjects,
  type ToolConfig,
  toolConfigReader,
} from "@nikovirtala/ledger";
import { issueKind, type SourceLog } from "./kind.js";
import { DECISIONS, type DecisionView } from "./link-kinds.js";
import type { IssueLog } from "./log.js";

/** The repository's own decision log, as issues reads it for `implements` links. */
export interface DecisionLogRead {
  /** adr's log root, `docs/adr` by default. */
  readonly root: string;
  /** adr's config file, or `null` when there is none. */
  readonly configPath: string | null;
  /** adr's own numbering: its main branch, and its committed index in a shallow clone. */
  readonly numbering: Numbering;
  /** Every subject id in the log, folded or not. */
  readonly ids: ReadonlySet<string>;
  /** Folded decisions only, with adr's displays. */
  readonly views: ReadonlyMap<string, DecisionView>;
  /**
   * The folded log, which ledger follows `adr:<id>` links into: pass it as `IssueOptions.logs`
   * (`readIssuesFrom` does when it is given `decisions`). Absent for a log held as data.
   */
  readonly log?: KindLog;
}

/**
 * adr's `[log] main_branch` and `[log] index`, validated with adr's own rules (ledger's
 * `parseNumberingKeys`, which adr's `parseAdrConfig` uses too), so issues refuses exactly the files
 * adr refuses and never an `adr.toml` over keys it doesn't read. Throws `ConfigError` naming adr's
 * file and key. `openToolLog` sets `configPath` exactly when `config` is non-null, and its
 * `configuredRoot` already refuses a `[log]` that isn't a table with the same message.
 */
function adrNumberingKeys(config: ToolConfig | null, file: string | null): NumberingKeys {
  if (config === null) return { mainBranch: null, index: "none" };
  const r = toolConfigReader(config, file, DECISIONS.configName);
  return parseNumberingKeys(r.table("log"), r.fail, { indexValues: ["committed", "none"] });
}

/**
 * Reads the repository's own decision log from the same tree as the issue log (the `--ref`
 * commit, the index, or the work tree), with adr's numbers: adr's main branch, and in a shallow
 * clone with adr's `[log] index = "committed"` the numbers in its committed `index.md`
 * (ADR-0010). `null` when the repository has no decision log: no adr config and no subject.
 */
export async function readDecisionLog(log: IssueLog): Promise<DecisionLogRead | null> {
  const adr = await openToolLog({
    cwd: log.cwd,
    tool: DECISIONS.configName,
    kind: DECISIONS.kind,
    ref: log.ref,
    reader: log.reader,
    gitOptions: log.git.options,
  });
  const snapshot = await loadLog(adr.tree, { kind: adr.compiled, layout: adr.layout });
  if (adr.configPath === null && snapshot.subjects.size === 0) return null;
  const keys = adrNumberingKeys(adr.config, adr.configPath);
  const numbering = await numberToolLog(adr.git, {
    kind: DECISIONS.kind,
    layout: adr.layout,
    mainRef: keys.mainBranch,
    index: keys.index,
    ref: adr.ref,
  });
  return decisionLogOf(snapshot, adr.configPath, numbering);
}

/**
 * The git-free core of `readDecisionLog`: folds and projects a loaded decision log with the given
 * numbers, and keeps its folded log for the relation layer. Tests pass a MemoryTree's snapshot.
 */
export function decisionLogOf(
  snapshot: LogSnapshot,
  configPath: string | null,
  numbering: Numbering,
): DecisionLogRead {
  const folded: FoldedLogOf<typeof DECISIONS.kind> = foldLog(DECISIONS.kind, snapshot);
  return {
    root: snapshot.layout.root,
    configPath,
    numbering,
    ids: new Set(snapshot.subjects.keys()),
    views: projectLog(DECISIONS.kind, folded, { numbering }).views,
    log: { kind: DECISIONS.kind, log: folded, numbering },
  };
}

/** The local decision log as the `adr` source of `IssueOptions.sources`: its records. */
export function decisionSource(d: DecisionLogRead): SourceLog {
  return {
    kind: "adr",
    local: true,
    commit: null,
    subjects: new Map([...d.views].map(([id, v]) => [id, DECISIONS.foreign(v)])),
  };
}

/** The `kind` of a `[[sources]]` entry; config load refuses any other (`SOURCE_KINDS`). */
function sourceKind(kind: string): "issues" | "adr" {
  switch (kind) {
    case "issues":
    case "adr":
      return kind;
    default:
      throw new ConfigError(`sources kind must be "issues" or "adr", not ${JSON.stringify(kind)}`);
  }
}

/**
 * The map for `IssueOptions.sources` without reading any cache: `adr` (the local decision log)
 * when the repository has one, and each `[[sources]]` entry unread (`subjects: null`), so
 * references into it aren't checked.
 */
export function sourceLogsOf(
  decisions: DecisionLogRead | null,
  config: ToolConfig | null,
): ReadonlyMap<string, SourceLog> {
  const out = new Map<string, SourceLog>();
  if (decisions !== null) out.set(DECISIONS.name, decisionSource(decisions));
  for (const s of config?.sources ?? []) {
    out.set(s.name, { kind: sourceKind(s.kind), local: false, subjects: null, commit: null });
  }
  return out;
}

/** What `readIssueSources` read: the logs references can name, and each source's status. */
export interface IssueSources {
  /** `IssueOptions.sources`: the local decision log and every `[[sources]]` entry. */
  readonly logs: ReadonlyMap<string, SourceLog>;
  /** What each `[[sources]]` entry resolved to; the local decision log isn't a source here. */
  readonly statuses: readonly SourceStatus[];
  /** Cached sources without a log at their root. */
  readonly notes: readonly string[];
}

/** A cached source's subjects, folded with its kind and numbered from its committed index. */
function foreignSubjects(
  fetched: FetchedSource,
  kind: "issues" | "adr",
): Promise<SourceSubjects<string>> {
  return kind === "adr"
    ? readSourceSubjects<typeof DECISIONS.kind, string>(fetched, DECISIONS.kind, DECISIONS.foreign)
    : readSourceSubjects<typeof issueKind, string>(fetched, issueKind, (v) => ({
        status: v.state,
        display: v.display,
        title: v.title,
        effective: v.canonical,
      }));
}

/**
 * The logs an issue log's references can name, with the `[[sources]]` read under ark's fetch
 * policy: from the local cache only (`fetch: "cache"`, the default; an uncached source is
 * `subjects: null` and its references aren't checked), or fetched first (`"network"`, a failed
 * fetch throws `SourceFetchError`). Each cached source is folded with its kind (`issues`, or
 * the decisions' kind from `link-kinds.ts`) and numbered from its committed `index.md`.
 */
export async function readIssueSources(
  log: IssueLog,
  o: {
    readonly fetch?: "cache" | "network";
    /** The local decision log, when the caller read it already. */
    readonly decisions?: DecisionLogRead | null;
  } = {},
): Promise<IssueSources> {
  const decisions = o.decisions === undefined ? await readDecisionLog(log) : o.decisions;
  const logs = new Map<string, SourceLog>();
  if (decisions !== null) logs.set(DECISIONS.name, decisionSource(decisions));
  const notes: string[] = [];
  const reads = await readSources(log.git, log.config?.sources ?? [], {
    fetch: o.fetch ?? "cache",
  });
  for (const r of reads) {
    const kind = sourceKind(r.config.kind);
    if (r.source === null) {
      logs.set(r.config.name, { kind, local: false, subjects: null, commit: null });
      continue;
    }
    const found = await foreignSubjects(r.source, kind);
    if (found.empty) {
      notes.push(
        `source ${r.config.name} has no ${kind === "adr" ? "decision" : "issue"} log at ${found.root} in ${r.source.commit.slice(0, 12)}`,
      );
    }
    logs.set(r.config.name, {
      kind,
      local: false,
      subjects: found.subjects,
      commit: r.source.commit,
    });
  }
  return { logs, statuses: reads.map((r) => r.status), notes };
}

/** The other logs an issue log's references can name, from the cache (`readIssueSources`). */
export async function readSourceLogs(
  log: IssueLog,
  o: { readonly fetch?: "cache" | "network" } = {},
): Promise<ReadonlyMap<string, SourceLog>> {
  return (await readIssueSources(log, o)).logs;
}
