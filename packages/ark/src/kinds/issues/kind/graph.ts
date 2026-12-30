import type { FoldedLog, FoldedSubject, RelationGraph, ResolvedLink } from "@nikovirtala/ledger";
import type { IssueState } from "./reduce.js";
import { ISSUES, relationsOf } from "./relations.js";
import type { IssueEvents, IssueStatus } from "./schemas.js";

type Subject = FoldedSubject<IssueStatus, IssueState, IssueEvents>;
type Log = FoldedLog<IssueStatus, IssueState, IssueEvents>;

/** One edge of a relation graph: `from` → `to`, through the duplicate `via` for an effective edge. */
export interface GraphEdge {
  readonly from: string;
  readonly to: string;
  /** The duplicate the edge goes through (`X → C via T`); `null` for a stored (raw) edge. */
  readonly via: string | null;
  /** The event that made the link behind the edge current (`IssueLink.event`). */
  readonly event: string;
}

/** One strongly connected component that is a cycle, as `issue/cycle` reports it. */
export interface GraphCycle {
  readonly rel: "depends-on" | "part-of";
  /** The smallest id of the component (UTF-16 order). */
  readonly subject: string;
  /**
   * The component's other ids and the duplicates its effective edges go through (each `via` and
   * the later duplicates on its way to the canonical issue), sorted; so a change to any of them
   * keeps the finding in a `"changed"` scope.
   */
  readonly related: readonly string[];
  /** The shortest cycle from `subject` back to it, as edges. */
  readonly path: readonly GraphEdge[];
}

/** The derived relation fields of one folded issue (design "Derived fields"). */
export interface DerivedFields {
  readonly depends_on: readonly string[];
  readonly blocks: readonly string[];
  readonly blocked_by_open: readonly string[];
  readonly blocked: boolean;
  readonly parent: string | null;
  readonly children: readonly string[];
  readonly relates_to: readonly string[];
  readonly implements: readonly string[];
  readonly duplicates: readonly string[];
  readonly canonical: string | null;
  readonly ready: boolean;
}

/** The relation graph of one folded issue log, built once per `FoldedLog`. */
export interface IssueGraph {
  /** Follows `duplicate_of` to the last folded issue on the chain; `null` on a duplicate cycle. */
  canonicalOf(id: string): string | null;
  /**
   * The duplicates `canonicalOf(id)` follows: `id` and each later duplicate before the canonical
   * issue. Empty when `id` is its own canonical issue, isn't folded, or is on a duplicate cycle.
   */
  duplicateChain(id: string): readonly string[];
  /** Derived fields of a folded issue; `null` for an unfolded or missing one. */
  fields(id: string): DerivedFields | null;
  /** Edges of the effective `depends-on` graph, in neighbour order per source. */
  readonly dependsOn: readonly GraphEdge[];
  /** Edges of the `part-of` graph, in neighbour order per source. */
  readonly partOf: readonly GraphEdge[];
  /** Every qualifying component of both graphs: `depends-on` ones first, then by subject. */
  readonly cycles: readonly GraphCycle[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort(cmp);

/** Neighbour order: target id, raw before effective, via id. */
function compareEdges(a: GraphEdge, b: GraphEdge): number {
  if (a.to !== b.to) return cmp(a.to, b.to);
  if ((a.via === null) !== (b.via === null)) return a.via === null ? -1 : 1;
  return cmp(a.via ?? "", b.via ?? "");
}

/** Tarjan's strongly connected components of `nodes` (sorted) over `out`. */
function components(
  nodes: readonly string[],
  out: ReadonlyMap<string, readonly GraphEdge[]>,
): string[][] {
  let next = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const result: string[][] = [];
  const visit = (v: string) => {
    index.set(v, next);
    low.set(v, next);
    next++;
    stack.push(v);
    onStack.add(v);
    for (const e of out.get(v) ?? []) {
      if (!index.has(e.to)) {
        visit(e.to);
        low.set(v, Math.min(low.get(v) ?? 0, low.get(e.to) ?? 0));
      } else if (onStack.has(e.to)) {
        low.set(v, Math.min(low.get(v) ?? 0, index.get(e.to) ?? 0));
      }
    }
    if (low.get(v) === index.get(v)) {
      const scc: string[] = [];
      for (;;) {
        const w = stack.pop();
        if (w === undefined) break;
        onStack.delete(w);
        scc.push(w);
        if (w === v) break;
      }
      result.push(scc.sort(cmp));
    }
  };
  for (const v of nodes) if (!index.has(v)) visit(v);
  return result;
}

/** The first shortest cycle from `start` back to it inside `scc`, by BFS in neighbour order. */
function shortestCycle(
  start: string,
  scc: ReadonlySet<string>,
  out: ReadonlyMap<string, readonly GraphEdge[]>,
): GraphEdge[] {
  const via = new Map<string, GraphEdge>();
  const queue = [start];
  const seen = new Set([start]);
  for (let i = 0; i < queue.length; i++) {
    const v = queue[i] as string;
    for (const e of out.get(v) ?? []) {
      if (!scc.has(e.to)) continue;
      if (e.to === start) {
        const path = [e];
        let cur = v;
        while (cur !== start) {
          const back = via.get(cur);
          if (back === undefined) break;
          path.unshift(back);
          cur = back.from;
        }
        return path;
      }
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      via.set(e.to, e);
      queue.push(e.to);
    }
  }
  return [];
}

/** The cycles of one graph: components of two or more nodes, or one node with a self-loop. */
function cyclesOf(
  rel: "depends-on" | "part-of",
  edges: readonly GraphEdge[],
  chainOf: (id: string) => readonly string[],
): GraphCycle[] {
  const out = new Map<string, GraphEdge[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e]);
  for (const list of out.values()) list.sort(compareEdges);
  const nodes = sorted(edges.flatMap((e) => [e.from, e.to]));
  const found: GraphCycle[] = [];
  for (const scc of components(nodes, out)) {
    const [subject] = scc;
    if (subject === undefined) continue;
    const loop = (out.get(subject) ?? []).some((e) => e.to === subject);
    if (scc.length < 2 && !loop) continue;
    const members = new Set(scc);
    const through = edges.flatMap((e) =>
      e.via !== null && members.has(e.from) && members.has(e.to) ? chainOf(e.via) : [],
    );
    found.push({
      rel,
      subject,
      related: sorted([...scc.slice(1), ...through]).filter((id) => id !== subject),
      path: shortestCycle(subject, new Set(scc), out),
    });
  }
  return found.sort((a, b) => cmp(a.subject, b.subject));
}

/** `depends-on cycle: A → C (via duplicate B) → A`. */
export function cycleMessage(c: GraphCycle): string {
  const steps = c.path.map((e) => ` → ${e.to}${e.via === null ? "" : ` (via duplicate ${e.via})`}`);
  return `${c.rel} cycle: ${c.subject}${steps.join("")}`;
}

/** A link whose target is an issue of this log that has folded state, other than its own. */
const toIssue = (l: ResolvedLink): string | null =>
  l.target.status === "found" &&
  l.target.end.source === null &&
  l.target.end.kind === ISSUES &&
  l.target.end.id !== l.from.id
    ? l.target.end.id
    : null;

/**
 * Derives the graph from the links ledger followed (`relations`): the order of a record's links,
 * what links to it, and the record that stands for a duplicate. The cycles, what blocks and what is
 * ready are issues' own rules over those.
 */
function build(log: Log, relations: RelationGraph): IssueGraph {
  const folded = new Map<string, Subject>();
  for (const [id, s] of log.subjects) if (s.status !== null && s.state !== null) folded.set(id, s);
  const linksOf = (id: string) => relations.forward(ISSUES, id);
  const targets = (id: string, rel: string) =>
    linksOf(id)
      .filter((l) => l.rel === rel)
      .map((l) => l.to);

  // The issue that tracks the work: the last folded issue on the chain of duplicates, `null` on a
  // cycle. A chain that ends at an issue that isn't folded stops before it.
  const canonical = new Map<string, string | null>();
  const chains = new Map<string, readonly string[]>();
  const standIn = (id: string): { canonical: string | null; chain: readonly string[] } => {
    const s = relations.end(ISSUES, id)?.standIn ?? null;
    if (s === null) return { canonical: id, chain: [] };
    if (s.ended === "cycle") return { canonical: null, chain: [] };
    const reached = s.ended === "missing" ? s.chain.slice(0, -1) : s.chain;
    return {
      canonical: reached.at(-1) ?? id,
      // `id` and each later duplicate before the canonical issue.
      chain: reached.length === 0 ? [] : [id, ...reached.slice(0, -1)],
    };
  };
  const canonicalOf = (id: string): string | null => {
    const known = canonical.get(id);
    if (known !== undefined) return known;
    const s = standIn(id);
    canonical.set(id, s.canonical);
    chains.set(id, s.chain);
    return s.canonical;
  };
  const chainOf = (id: string): readonly string[] => {
    canonicalOf(id);
    return chains.get(id) ?? [];
  };
  const isDuplicate = (id: string) => linksOf(id).some((l) => l.rel === "duplicate-of");

  const dependsOn: GraphEdge[] = [];
  const partOf: GraphEdge[] = [];
  for (const [x] of folded) {
    for (const link of linksOf(x)) {
      const to = toIssue(link);
      if (to === null) continue;
      if (link.rel === "depends-on") {
        dependsOn.push({ from: x, to, via: null, event: link.event });
        const c = isDuplicate(to) ? canonicalOf(to) : null;
        if (c !== null && c !== to) dependsOn.push({ from: x, to: c, via: to, event: link.event });
      } else if (link.rel === "part-of") {
        partOf.push({ from: x, to, via: null, event: link.event });
      }
    }
  }
  const from = (id: string, rel: string) =>
    relations
      .backward(ISSUES, id)
      .filter((l) => l.rel === rel)
      .map((l) => l.from.id);

  const fields = new Map<string, DerivedFields>();
  const fieldsOf = (id: string): DerivedFields | null => {
    const known = fields.get(id);
    if (known !== undefined) return known;
    const s = folded.get(id);
    if (s === undefined || s.status === null || s.state === null) return null;
    const st = s.state;
    const status = s.status;
    const dependsOnIds = sorted(targets(id, "depends-on"));
    const blockedByOpen = sorted(
      dependsOnIds.flatMap((t) => {
        if (t.includes(":") || !folded.has(t)) return [];
        const c = canonicalOf(t) ?? t;
        return c === id || folded.get(c)?.status === "closed" ? [] : [c];
      }),
    );
    const blocked = status !== "closed" && blockedByOpen.length > 0;
    const kids = sorted(from(id, "part-of"));
    const openChild = kids.some((k) => folded.get(k)?.status !== "closed");
    const f: DerivedFields = {
      depends_on: dependsOnIds,
      blocks: sorted(from(id, "depends-on")),
      blocked_by_open: blockedByOpen,
      blocked,
      parent: targets(id, "part-of")[0] ?? null,
      children: kids,
      relates_to: sorted(targets(id, "relates-to")),
      implements: sorted(targets(id, "implements")),
      duplicates: sorted(from(id, "duplicate-of")),
      canonical: canonicalOf(id),
      ready: status === "open" && !blocked && st.assignees.length === 0 && !openChild,
    };
    fields.set(id, f);
    return f;
  };

  return {
    canonicalOf: (id) => (folded.has(id) ? canonicalOf(id) : null),
    duplicateChain: (id) => (folded.has(id) ? chainOf(id) : []),
    fields: fieldsOf,
    dependsOn,
    partOf,
    cycles: [
      ...cyclesOf("depends-on", dependsOn, chainOf),
      ...cyclesOf("part-of", partOf, chainOf),
    ],
  };
}

const graphs = new WeakMap<object, { relations: RelationGraph; graph: IssueGraph }>();

/**
 * The relation graph and derived fields of a folded issue log, from the links ledger followed
 * (`relations`, or `relationsOf(log, { sources: null })`): local edges only. Built once per `FoldedLog` and
 * relation graph, so projecting every issue is O(n + edges).
 */
export function issueGraphOver(log: Log, relations: RelationGraph): IssueGraph {
  const known = graphs.get(log);
  if (known !== undefined && known.relations === relations) return known.graph;
  const graph = build(log, relations);
  graphs.set(log, { relations, graph });
  return graph;
}

/**
 * The relation graph and derived fields of a folded issue log: current links of folded subjects,
 * local edges only. Built once per `FoldedLog` object, so projecting every issue is O(n + edges).
 */
export function issueGraph(log: Log): IssueGraph {
  return issueGraphOver(log, relationsOf(log, { sources: null }));
}
