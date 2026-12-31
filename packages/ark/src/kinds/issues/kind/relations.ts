import {
  type AnyKind,
  type FoldedLog,
  type FoldedLogOf,
  type KindLog,
  type RelationGraph,
  resolveRelations,
} from "@nikovirtala/ledger";
import type { IssueState } from "./reduce.js";
import type { SourceLog } from "./rules.js";
import type { IssueEvents, IssueStatus, Rel } from "./schemas.js";

// What issues asks ledger's relation layer for. Everything issues adds to the answer (wording, order,
// its own rules) is in `rules.ts` and `graph.ts`; nothing here words a message.

type Log = FoldedLog<IssueStatus, IssueState, IssueEvents>;

/** The kind's own name in the layer: `Kind.sourceName`, as a link's prefix and a relation's `to` say. */
export const ISSUES = "issues";

/** The name of the repository's own decision log among `IssueOptions.sources`. */
export const DECISION_LOG = "adr";

/**
 * The name of the repository's own plan log, which no version of issues has yet: a link to
 * `plan:<id>` is read and not checked (ARK-53), and never written (ARK-58).
 */
export const PLAN_LOG = "plan";

/** What the graph is built from: the sources, and the repository's own logs of other kinds. */
export interface RelationOptions {
  readonly sources: ReadonlyMap<string, SourceLog> | null;
  readonly logs?: readonly KindLog[] | undefined;
}

interface Built {
  readonly sources: ReadonlyMap<string, SourceLog> | null;
  readonly logs: readonly KindLog[] | undefined;
  readonly graph: RelationGraph;
}

const built = new WeakMap<object, Built>();
let builds = 0;

/** How many graphs `relationsOf` has built in this process, for tests that count them. */
export const relationBuilds = (): number => builds;

/**
 * The links of one folded issue log, followed in both directions by ledger: issues and the
 * repository's logs of other kinds (`options.logs`, such as its decision log) as logs, and
 * `options.sources` as sources. `sources: null` (not read) leaves a link's prefix unchecked.
 *
 * A `SourceLog` that is `local` and has no log in `logs` is read as the source of its name, which
 * ledger reads as the records of the kind of that name. When `logs` has a log of that kind, the log
 * is read and the source's subjects are not. Built once for a log and the same `options`; `relate`,
 * `project` and the views share it.
 */
export function relationsOf(log: Log, options: RelationOptions): RelationGraph {
  const { sources, logs } = options;
  const known = built.get(log);
  if (known !== undefined && known.sources === sources && known.logs === logs) return known.graph;
  const all: KindLog[] = [
    { kind: log.kind as AnyKind, log: log as unknown as FoldedLogOf<AnyKind> },
    ...(logs ?? []),
  ];
  builds++;
  const graph = resolveRelations({ logs: all, sources });
  built.set(log, { sources, logs, graph });
  return graph;
}

/** One current link of an issue that a person can write, as `link` and `unlink` name it. */
export interface WrittenLink {
  readonly to: string;
  readonly rel: Rel;
  readonly event: string;
  /** What the link keeps for its target's kind (a plan's phase); left out when nothing. */
  readonly keeps?: Readonly<Record<string, unknown>>;
}

/**
 * The links an issue has now, in the order they became current, without the duplicate that closing
 * sets (`link` and `unlink` don't write it).
 */
export function writtenLinks(
  log: Log,
  options: RelationOptions,
  id: string,
): readonly WrittenLink[] {
  return relationsOf(log, options)
    .forward(ISSUES, id)
    .filter((l) => l.rel !== "duplicate-of")
    .map((l) => ({
      to: l.to,
      rel: l.rel as Rel,
      event: l.event,
      ...(Object.keys(l.keeps).length === 0 ? {} : { keeps: l.keeps }),
    }));
}

/** Every target an issue has now, the duplicate that closing sets included, as written. */
export function targetsOf(log: Log, options: RelationOptions, id: string): readonly string[] {
  return relationsOf(log, options)
    .forward(ISSUES, id)
    .map((l) => l.to);
}
