import { InvalidArgumentError } from "../errors.js";
import type { Numbering } from "../fold/numbering.js";
import type { AnyKind, FoldedLogOf, FoldedSubjectOf } from "../kind/types.js";
import { checkReference, type SourceEntry } from "../sources/check-reference.js";
import type { ForeignSubject } from "../sources/foreign-subject.js";
import { currentLinks, type Link } from "./links.js";

/** The log of one kind that the repository has, folded. */
export interface KindLog {
  readonly kind: AnyKind;
  readonly log: FoldedLogOf<AnyKind>;
  /** Display numbers of the log; without them a record's display is its id. */
  readonly numbering?: Numbering;
}

/** A record of another repository's log, as `[[sources]]` read it. */
export type ForeignRecord = ForeignSubject & {
  /** How the record ended, when its kind has resolutions. */
  readonly resolution?: string | null;
};

/** One `[[sources]]` entry: a log of another repository. */
export interface RelationSource {
  /** The kind of the log, by `Kind.sourceName`. */
  readonly kind: string;
  /** The folded records; `null` when the log isn't read, so links into it aren't checked. */
  readonly subjects: ReadonlyMap<string, ForeignRecord> | null;
}

/** What `resolveRelations` reads: every log the repository has, and the sources. */
export interface RelationInput {
  /** One log per kind, in any order. */
  readonly logs: readonly KindLog[];
  /** `[[sources]]` by name; `null`: not read, so a link's prefix that no kind takes isn't checked. */
  readonly sources?: ReadonlyMap<string, RelationSource> | null;
}

/** A record, named by its kind and its id in its log. */
export interface RecordRef {
  readonly kind: string;
  readonly id: string;
}

/** The record that now stands for another, followed to its end. */
export interface StandIn {
  /**
   * The stand-ins in order: the record that stands for the target, the one that stands for that, and
   * so on. A record in another log is written as the link wrote it (`<source>:<id>`) and ends the
   * chain.
   */
  readonly chain: readonly string[];
  /**
   * Why the chain ends: `record` at a record that has none; `missing` at one that isn't in the
   * log; `elsewhere` at one in another log; `cycle` when the next one is a record the chain, or
   * the target, has already passed (`cycleAt`).
   */
  readonly ended: "record" | "missing" | "elsewhere" | "cycle";
  readonly cycleAt: string | null;
}

/** What ledger shows of the record at the other end of a link. */
export interface LinkEnd {
  readonly kind: string;
  /** The `[[sources]]` name; `null` for a log of this repository. */
  readonly source: string | null;
  readonly id: string;
  /** What the kind's numbering makes of the record's number, such as `T-7`, or the id. */
  readonly display: string;
  /** `null` when the record's kind declares no relations, so it can't say. */
  readonly title: string | null;
  readonly state: string;
  readonly resolution: string | null;
  /** `null` when nothing stands for the record. */
  readonly standIn: StandIn | null;
}

/** Where a link's target is. The kind check against the relation's `to` is a problem, not a status. */
export type LinkTarget =
  | { readonly status: "found"; readonly end: LinkEnd }
  /** In a log of this repository, and has no valid first event. */
  | { readonly status: "unfolded"; readonly kind: string; readonly id: string }
  | {
      readonly status: "missing";
      readonly kind: string;
      readonly source: string | null;
      readonly id: string;
    }
  /**
   * In a source that isn't read, or, when `sources` is `null`, behind a prefix no kind takes: then
   * `kind` is `null`.
   */
  | {
      readonly status: "unread";
      readonly kind: string | null;
      readonly source: string;
      readonly id: string;
    }
  /** A kind that a relation names and the repository doesn't have, such as `plan:…` before plans exist. */
  | { readonly status: "not-here"; readonly kind: string; readonly id: string }
  /** The prefix is neither a kind nor a source. */
  | { readonly status: "unknown-source"; readonly source: string; readonly id: string };

/** A link of one record, with what it keeps and where it leads. */
export interface ResolvedLink {
  readonly from: RecordRef;
  readonly rel: string;
  /** The target as written. */
  readonly to: string;
  /** The fields the relation keeps for the target's kind that the link states. */
  readonly keeps: Readonly<Record<string, unknown>>;
  /** Names the link states that the relation doesn't keep for that kind; read, never an error. */
  readonly ignored: readonly string[];
  /** The first event that made the link current. */
  readonly event: string;
  readonly target: LinkTarget;
}

interface ProblemBase {
  readonly from: RecordRef;
  readonly rel: string;
  /** The target as written; of the latest link for `too-many`. */
  readonly to: string;
  readonly event: string;
}

/** What is wrong with a link. ledger words no message: the kind that declares the relation does. */
export type LinkProblem =
  | (ProblemBase & { readonly code: "unknown-source"; readonly source: string })
  | (ProblemBase & {
      readonly code: "wrong-kind";
      readonly expected: readonly string[];
      readonly actual: string;
    })
  | (ProblemBase & { readonly code: "unread-source"; readonly source: string })
  /** `source` as in the `missing` target: `null` for a log of this repository, the prefix a kind. */
  | (ProblemBase & { readonly code: "missing-target"; readonly source: string | null })
  | (ProblemBase & { readonly code: "unfolded-target" })
  /**
   * The record links to itself. It is no other problem (not a wrong kind, not counted for
   * `too-many`) and leaves no link backward, so a kind that allows or ignores it can leave it out.
   */
  | (ProblemBase & { readonly code: "self" })
  | (ProblemBase & {
      readonly code: "too-many";
      readonly max: number;
      /** Every target the record has through the relation, in link order. */
      readonly targets: readonly string[];
    });

/** The links of one repository, followed in both directions. Built by `resolveRelations`. */
export interface RelationGraph {
  /** A record's links, in the order they became current; `[]` for an unknown or unfolded one. */
  forward(kind: string, id: string): readonly ResolvedLink[];
  /**
   * The links of this repository's logs that lead to the record, by kind and id of the record
   * that starts them. Links into a source can't be followed back.
   */
  backward(kind: string, id: string): readonly ResolvedLink[];
  /** The record as a link's other end sees it; `null` when it isn't in a log or isn't folded. */
  end(kind: string, id: string): LinkEnd | null;
  /**
   * The record that stands for `end`, as a link's other end sees it: the last of its `standIn`
   * chain, in the same log or the same source. `null` when nothing stands for `end`, when the chain
   * ends at a record that is missing, in a log that isn't read, or in a cycle.
   */
  standInEnd(end: LinkEnd): LinkEnd | null;
  /** Every problem, by kind and record id, then in link order. */
  readonly problems: readonly LinkProblem[];
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const NONE: readonly never[] = Object.freeze([]);

type Subject = FoldedSubjectOf<AnyKind>;

interface Place extends SourceEntry<LinkEnd> {
  readonly kind: string;
  readonly subjects: ReadonlyMap<string, LinkEnd>;
}

interface Prepared {
  readonly entry: KindLog;
  readonly name: string;
  /** Folded subjects by id, ascending. */
  readonly folded: ReadonlyMap<string, Subject>;
  readonly links: ReadonlyMap<string, readonly Link[]>;
  readonly ends: Map<string, LinkEnd>;
}

function displayOf(entry: KindLog, subject: Subject): string {
  const numbering = entry.kind.def.numbering;
  const n = entry.numbering?.byId.get(subject.id);
  const numbered = subject.applied.some((a) => a.event.type === numbering?.on);
  return n === undefined || numbering === undefined || !numbered ? subject.id : numbering.format(n);
}

/**
 * Follows the stand-in relation from `id` inside one log. A record with two links of that relation
 * (a declaration that lets one event add to another's) is stood in for by the later one, as a
 * record that is replaced holds only its latest replacement.
 */
function standInOf(id: string, p: Prepared): StandIn | null {
  const rel = p.entry.kind.def.relations?.standIn;
  if (rel === undefined) return null;
  const nextOf = (cur: string): string | null =>
    p.links.get(cur)?.findLast((l) => l.rel === rel)?.to ?? null;
  const seen = new Set([id]);
  const chain: string[] = [];
  let cur = id;
  for (;;) {
    const next = nextOf(cur);
    if (next === null) return chain.length === 0 ? null : { chain, ended: "record", cycleAt: null };
    if (seen.has(next)) return { chain, ended: "cycle", cycleAt: next };
    chain.push(next);
    seen.add(next);
    if (next.includes(":")) return { chain, ended: "elsewhere", cycleAt: null };
    if (!p.folded.has(next)) return { chain, ended: "missing", cycleAt: null };
    cur = next;
  }
}

function prepare(entry: KindLog): Prepared {
  const decl = entry.kind.def.relations;
  const folded = new Map<string, Subject>();
  for (const id of [...entry.log.subjects.keys()].sort(cmp)) {
    const s = entry.log.subjects.get(id) as Subject;
    if (s.status !== null && s.state !== null) folded.set(id, s);
  }
  const links = new Map<string, readonly Link[]>();
  if (decl !== undefined) {
    for (const [id, s] of folded) links.set(id, currentLinks(entry.kind.name, decl, s.applied));
  }
  const p: Prepared = { entry, name: entry.kind.sourceName, folded, links, ends: new Map() };
  for (const [id, s] of folded) {
    const summary = decl?.describe(s);
    p.ends.set(id, {
      kind: p.name,
      source: null,
      id,
      display: displayOf(entry, s),
      title: summary?.title ?? null,
      state: s.status as string,
      resolution: summary?.resolution ?? null,
      standIn: standInOf(id, p),
    });
  }
  return p;
}

/** A foreign record as a link end: its `effective` is the record in force, already followed. */
function foreignEnd(kind: string, source: string, id: string, f: ForeignRecord): LinkEnd {
  const standIn: StandIn | null =
    f.effective === null
      ? { chain: [], ended: "cycle", cycleAt: null }
      : f.effective === id
        ? null
        : { chain: [f.effective], ended: "elsewhere", cycleAt: null };
  return {
    kind,
    source,
    id,
    display: f.display,
    title: f.title,
    state: f.status,
    resolution: f.resolution ?? null,
    standIn,
  };
}

const key = (kind: string, id: string) => `${kind}\0${id}`;

/**
 * Follows the links of every log of a repository in one pass, in both directions, from the
 * relations the kinds declare. Pure: it returns data, words no message and reads nothing but its
 * input. The same input gives the same order: records by kind name and id, a record's links in the
 * order they became current, and links into a record by the record that starts them.
 *
 * A link's prefix is looked up in this order: a kind of the repository that declares `prefix`
 * (`notes:<id>` names the log of the notes kind), a kind that some relation names and the repository doesn't have (the target is
 * `not-here`, not an error, unless `input.sources` has a source of that name: then its records are
 * read), then `input.sources`, through `checkReference`. A link without a
 * prefix names a record of its own log. Throws `InvalidArgumentError` for two logs of one kind.
 */
export function resolveRelations(input: RelationInput): RelationGraph {
  const prepared = new Map<string, Prepared>();
  for (const entry of input.logs) {
    const name = entry.kind.sourceName;
    if (prepared.has(name)) {
      throw new InvalidArgumentError(`two logs of kind ${JSON.stringify(name)}`);
    }
    prepared.set(name, prepare(entry));
  }
  const names = [...prepared.keys()].sort(cmp);
  const absent = new Set<string>();
  for (const p of prepared.values()) {
    for (const def of Object.values(p.entry.kind.def.relations?.relations ?? {})) {
      for (const k of def.to) if (!prepared.has(k)) absent.add(k);
    }
  }
  // Only a kind that says its name may be a prefix is named by one; the rest are sources' names.
  const places = new Map<string, Place>(
    [...prepared]
      .filter(([, p]) => p.entry.kind.def.relations?.prefix === true)
      .map(([name, p]) => [name, { kind: name, subjects: p.ends }]),
  );
  const sources = input.sources ?? null;

  const forward = new Map<string, ResolvedLink[]>();
  const incoming = new Map<string, ResolvedLink[]>();
  const problems: LinkProblem[] = [];
  /** Links of a record to itself: a problem of their own, counted for nothing else. */
  const selves = new Set<ResolvedLink>();

  const targetOf = (p: Prepared, ref: string): LinkTarget => {
    const own = checkReference<LinkEnd, Place>(ref, {
      local: {
        has: (id) => p.entry.log.subjects.has(id),
        folded: (id) => p.folded.has(id),
      },
      sources: places,
    });
    switch (own.result) {
      case "local-missing":
        return { status: "missing", kind: p.name, source: null, id: ref };
      case "local-unfolded":
        return { status: "unfolded", kind: p.name, id: ref };
      case "found-local":
        return { status: "found", end: p.ends.get(ref) as LinkEnd };
      case "found":
        return { status: "found", end: own.subject };
      case "not-in-source":
        return { status: "missing", kind: own.log.kind, source: null, id: own.id };
      case "unchecked": // `places` reads every log it holds, so it never gives this
      case "malformed-source":
      case "unknown-source": {
        const other = checkReference<ForeignRecord, RelationSource>(ref, {
          local: { has: () => false, folded: () => false },
          sources,
        });
        // A kind that a relation names and the repository doesn't have is not here, unless the
        // caller holds its records as a source of that name.
        const held =
          other.result === "found" ||
          other.result === "not-in-source" ||
          (other.result === "unchecked" && other.log !== null);
        if (absent.has(own.source) && !held) {
          return { status: "not-here", kind: own.source, id: own.id };
        }
        switch (other.result) {
          case "found":
            return {
              status: "found",
              end: foreignEnd(other.log.kind, other.source, other.id, other.subject),
            };
          case "not-in-source":
            return {
              status: "missing",
              kind: other.log.kind,
              source: other.source,
              id: other.id,
            };
          case "unchecked":
            return {
              status: "unread",
              kind: other.log === null ? null : other.log.kind,
              source: other.source,
              id: other.id,
            };
          default:
            return { status: "unknown-source", source: own.source, id: own.id };
        }
      }
    }
    return { status: "unknown-source", source: "", id: ref };
  };

  const kindOf = (t: LinkTarget): string | null =>
    t.status === "found" ? t.end.kind : t.status === "unknown-source" ? null : t.kind;

  for (const name of names) {
    const p = prepared.get(name) as Prepared;
    const decl = p.entry.kind.def.relations;
    if (decl === undefined) continue;
    for (const [id, links] of p.links) {
      const from: RecordRef = { kind: name, id };
      const resolved: ResolvedLink[] = [];
      for (const link of links) {
        const def = Object.hasOwn(decl.relations, link.rel) ? decl.relations[link.rel] : undefined;
        if (def === undefined) continue;
        const target = targetOf(p, link.to);
        const kind = kindOf(target);
        const kept = def.keeps;
        const allowed =
          kind === null || kept === undefined || !Object.hasOwn(kept, kind)
            ? []
            : (kept[kind] ?? []);
        const keeps = Object.fromEntries(
          Object.entries(link.keeps).filter(([field]) => allowed.includes(field)),
        );
        const r: ResolvedLink = {
          from,
          rel: link.rel,
          to: link.to,
          keeps,
          ignored: Object.keys(link.keeps)
            .filter((f) => !allowed.includes(f))
            .sort(cmp),
          event: link.event,
          target,
        };
        resolved.push(r);
        const self =
          target.status === "found" &&
          target.end.source === null &&
          target.end.kind === name &&
          target.end.id === id;
        if (self) selves.add(r);
        if (target.status === "found" && target.end.source === null && !self) {
          const k = key(target.end.kind, target.end.id);
          const list = incoming.get(k);
          if (list === undefined) incoming.set(k, [r]);
          else list.push(r);
        }
        const base = { from, rel: link.rel, to: link.to, event: link.event };
        if (self) {
          problems.push({ ...base, code: "self" });
        } else if (target.status === "unknown-source") {
          problems.push({ ...base, code: "unknown-source", source: target.source });
        } else if (kind !== null && !def.to.includes(kind)) {
          problems.push({ ...base, code: "wrong-kind", expected: def.to, actual: kind });
        } else if (target.status === "unread") {
          problems.push({ ...base, code: "unread-source", source: target.source });
        } else if (target.status === "missing") {
          problems.push({ ...base, code: "missing-target", source: target.source });
        } else if (target.status === "unfolded") {
          problems.push({ ...base, code: "unfolded-target" });
        }
      }
      forward.set(key(name, id), resolved);
      for (const [rel, def] of Object.entries(decl.relations)) {
        if (def.max === undefined) continue;
        const of = resolved.filter((r) => r.rel === rel && !selves.has(r));
        const last = of[of.length - 1];
        if (last === undefined || of.length <= def.max) continue;
        problems.push({
          code: "too-many",
          from,
          rel,
          to: last.to,
          event: last.event,
          max: def.max,
          targets: of.map((r) => r.to),
        });
      }
    }
  }

  return {
    forward: (kind, id) => forward.get(key(kind, id)) ?? NONE,
    backward: (kind, id) => incoming.get(key(kind, id)) ?? NONE,
    end: (kind, id) => prepared.get(kind)?.ends.get(id) ?? null,
    standInEnd: (end) => {
      const s = end.standIn;
      if (s === null || s.ended === "cycle" || s.ended === "missing") return null;
      const last = s.chain.at(-1);
      if (last === undefined) return null;
      if (end.source === null) {
        return s.ended === "record" ? (prepared.get(end.kind)?.ends.get(last) ?? null) : null;
      }
      const record = sources?.get(end.source)?.subjects?.get(last);
      return record === undefined ? null : foreignEnd(end.kind, end.source, last, record);
    },
    problems,
  };
}
