import type {
  Finding,
  JsonValue,
  LinkEnd,
  NumberingJson,
  RelationGraph,
  RelationSource,
  ResolvedLink,
} from "@nikovirtala/ledger";
import type { KindEntry, KindRead, KindShow, KindShowOptions } from "../kinds.js";
import type { ResolvedRef } from "../refs.js";

// `ark-record/v1` (ARK-8): what `show`, and later `list`, `search` and `for`, return. One shape for
// every kind: a header, the links of the record from both sides, and the kind's own document under
// `data`. This file names no kind. Everything a kind knows is behind its `KindEntry` (`kinds.ts`),
// so a new kind is a new entry there and no edit here (ADR-0036, ARK-20).
//
// Like the verb files, it imports types from other packages and nothing else, so reading the table
// of shared verbs loads no kind, no git and no MCP code (shared.test.ts): what it needs, it
// imports when a function runs.

/** One log a result was read from. */
export interface RecordLogEntry {
  /** The word people type, `adr` or `issues`. */
  readonly kind: string;
  readonly root: string;
  readonly ref: string | null;
  readonly commit: string | null;
  readonly numbering: NumberingJson;
  /** The `[[sources]]` entry read, or `null` for the repository's own log. */
  readonly source: string | null;
  /** Newer envelope or schema versions; upgrade ark. */
  readonly unreadable: readonly string[];
  /** First event wrong, or a body with no events; run `ark verify`. */
  readonly unfoldable: readonly string[];
  /** The findings of the log as a whole and of the records in the result. */
  readonly findings: readonly Finding[];
  readonly notes: readonly string[];
  /**
   * `list` with its default (only the active states) adds how many records of this log matched
   * every other filter and were left out only because their state is inactive (ARK-34). Absent
   * from `show`, and from a `list` that chose its states.
   */
  readonly inactive_omitted?: number;
  /** `for` only: the anchors of the paths asked that name no record of this log. */
  readonly unresolved?: readonly {
    readonly path: string;
    readonly ref: string;
    readonly line: number;
    readonly reason: "not-found" | "other-log";
  }[];
}

/** A record at the other end of a link, as ledger shows it. */
export interface RecordEnd {
  /** The word people type; for a record of a `[[sources]]` log, the kind of that log. `null` when unknown. */
  readonly kind: string | null;
  /** The `[[sources]]` name; `null` for this repository's own logs. */
  readonly source: string | null;
  readonly id: string;
  readonly display: string | null;
  readonly title: string | null;
  readonly state: string | null;
  readonly resolution: string | null;
}

/**
 * One link of a record, derived from both sides. `forward` links start at the record, as its log
 * says; `backward` links start at the record shown in `id` and end at this one, so a decision lists
 * what implements it with nothing written to its log. `status` is `found`, or why the other end
 * can't be shown (`missing`, `unfolded`, `unread`, `not-here`, `unknown-source`).
 */
export interface RecordLink extends RecordEnd {
  readonly direction: "forward" | "backward";
  readonly relation: string;
  readonly status: "found" | "missing" | "unfolded" | "unread" | "not-here" | "unknown-source";
  /** What the link keeps besides its target (a task's phase). */
  readonly keeps: Readonly<Record<string, unknown>>;
  /** The record that now stands for the other end (a superseded decision's successor), when one does. */
  readonly stand_in?: RecordEnd;
}

/** What `list`, `search` and `for` add beside a record: why it is in the result. */
export type RecordMatch = Readonly<Record<string, JsonValue>>;

/** One record of a result: the header every kind has, and the kind's own document. */
export interface RecordEntry {
  readonly kind: string;
  readonly id: string;
  /** `ADR-0012`, `?12`, or the id. */
  readonly display: string;
  readonly title: string;
  readonly state: string;
  /** The globs the record applies to; `[]` when its kind has no scope. */
  readonly scope: readonly string[];
  readonly links: readonly RecordLink[];
  /** The state header's warning (SUPERSEDED, DUPLICATE, BLOCKED, CLOSED …), or `null`. */
  readonly warning: string | null;
  /** What the kind's own command returns for the record, unchanged. */
  readonly data: JsonValue;
  /** Left out by `show`. */
  readonly match?: RecordMatch;
}

export interface RecordDocument {
  readonly format: "ark-record/v1";
  readonly logs: readonly RecordLogEntry[];
  readonly records: readonly RecordEntry[];
}

/** The `ark-record/v1` document of `records`, with the entry of every log read. */
export function recordDocument(
  logs: readonly RecordLogEntry[],
  records: readonly RecordEntry[],
): RecordDocument {
  return { format: "ark-record/v1", logs, records };
}

const endOf = (e: LinkEnd, kindName: (sourceName: string) => string): RecordEnd => ({
  kind: e.source === null ? kindName(e.kind) : e.kind,
  source: e.source,
  id: e.id,
  display: e.display,
  title: e.title,
  state: e.state,
  resolution: e.resolution,
});

const NO_END = {
  display: null,
  title: null,
  state: null,
  resolution: null,
} as const;

/** The link `r`, seen from one end: `forward` shows its target, `backward` the record that starts it. */
function linkOf(
  graph: RelationGraph,
  r: ResolvedLink,
  direction: RecordLink["direction"],
  kindName: (sourceName: string) => string,
): RecordLink {
  const base = { direction, relation: r.rel, keeps: r.keeps } as const;
  if (direction === "backward") {
    const end = graph.end(r.from.kind, r.from.id);
    return end === null
      ? {
          ...base,
          status: "unfolded",
          kind: kindName(r.from.kind),
          source: null,
          id: r.from.id,
          ...NO_END,
        }
      : { ...base, status: "found", ...endOf(end, kindName) };
  }
  const t = r.target;
  switch (t.status) {
    case "found": {
      const standIn = graph.standInEnd(t.end);
      return {
        ...base,
        status: "found",
        ...endOf(t.end, kindName),
        ...(standIn === null ? {} : { stand_in: endOf(standIn, kindName) }),
      };
    }
    case "unfolded":
      return {
        ...base,
        status: t.status,
        kind: kindName(t.kind),
        source: null,
        id: t.id,
        ...NO_END,
      };
    case "missing":
      return {
        ...base,
        status: t.status,
        kind: kindName(t.kind),
        source: t.source,
        id: t.id,
        ...NO_END,
      };
    case "unread":
      return { ...base, status: t.status, kind: t.kind, source: t.source, id: t.id, ...NO_END };
    case "not-here":
      return { ...base, status: t.status, kind: t.kind, source: null, id: t.id, ...NO_END };
    case "unknown-source":
      return { ...base, status: t.status, kind: null, source: t.source, id: t.id, ...NO_END };
  }
}

/**
 * The links of the record `id` of the log `sourceName`, from both sides: those its log states, in
 * the order they became current, then those that other records state toward it, in the graph's
 * order of their relation and display.
 */
export function recordLinks(
  graph: RelationGraph,
  sourceName: string,
  id: string,
  kindName: (sourceName: string) => string = (n) => n,
): readonly RecordLink[] {
  const incoming = graph
    .backward(sourceName, id)
    .map((r) => linkOf(graph, r, "backward", kindName));
  // The graph orders them by the id of the record that starts them, which reads as random: by
  // relation, then by display, numbers in order (`?9` before `?10`), then id.
  incoming.sort(
    (a, b) =>
      a.relation.localeCompare(b.relation, "en") ||
      (a.display ?? a.id).localeCompare(b.display ?? b.id, "en", { numeric: true }) ||
      a.id.localeCompare(b.id, "en"),
  );
  return [
    ...graph.forward(sourceName, id).map((r) => linkOf(graph, r, "forward", kindName)),
    ...incoming,
  ];
}

/** The records a repository has read for one command: its logs, its refs and the links between them. */
export interface RecordSet {
  /** The kinds the repository has, in `KINDS` order, each with its log read once. */
  readonly kinds: readonly { readonly entry: KindEntry; readonly read: KindRead }[];
  /** The record `input` names (ARK-10); `narrow` is `--kind`. Throws `UsageError` for no match or several. */
  resolve(
    input: string,
    o?: { readonly narrow?: readonly string[]; readonly verb?: string },
  ): Promise<ResolvedRef>;
  /** The record `target` as its kind shows it. */
  show(target: ResolvedRef, o: KindShowOptions): Promise<KindShow>;
  /** The record's links from both sides, over every log the repository has. */
  links(target: ResolvedRef): Promise<readonly RecordLink[]>;
  /** The header and data of the record `target`, shown with `o`. */
  entry(target: ResolvedRef, o: KindShowOptions): Promise<{ record: RecordEntry; shown: KindShow }>;
  /** The entry of each log, with the findings of the records in `shown` (their ids by kind name). */
  logs(shown: ReadonlyMap<string, ReadonlySet<string>>): readonly RecordLogEntry[];
  /**
   * The kinds a read is narrowed to: all for `null`, else the one named. Throws `UsageError` for a
   * kind the repository doesn't have. Links still resolve over every log.
   */
  choose(kind: string | null): readonly { readonly entry: KindEntry; readonly read: KindRead }[];
}

/**
 * Reads every kind the repository has (as of `o.ref`, else the work tree), once, for a shared verb.
 * Throws `UsageError` naming the commands that start a log when it has none (ARK-46). The links are
 * followed over all the logs, whichever kind the command is narrowed to.
 */
export async function openRecordSet(o: {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly ref: string | null;
}): Promise<RecordSet> {
  const { UsageError, resolveRelations } = await import("@nikovirtala/ledger");
  const { kindsAt, noKindMessage } = await import("../kinds-present.js");
  const { resolveRef } = await import("../refs.js");
  const present = await kindsAt(o.cwd, o.ref, { env: o.env });
  if (present.length === 0) throw new UsageError(noKindMessage());
  const kinds: { entry: KindEntry; read: KindRead }[] = [];
  for (const entry of present) {
    kinds.push({ entry, read: await entry.readLog({ cwd: o.cwd, env: o.env, ref: o.ref }) });
  }
  const byName = (name: string) => kinds.find((k) => k.entry.name === name);
  const kindName = (sourceName: string) =>
    kinds.find((k) => k.read.log.kind.sourceName === sourceName)?.entry.name ?? sourceName;

  let graph: RelationGraph | null = null;
  const graphOf = (): RelationGraph => {
    if (graph !== null) return graph;
    const sources = new Map<string, RelationSource>();
    let read = false;
    for (const { read: r } of kinds) {
      if (r.sources === null) continue;
      read = true;
      for (const [name, s] of r.sources) if (!sources.has(name)) sources.set(name, s);
    }
    graph = resolveRelations({
      logs: kinds.map((k) => k.read.log),
      sources: read ? sources : null,
    });
    return graph;
  };

  const need = (target: ResolvedRef) => {
    const k = byName(target.kind);
    if (k === undefined) throw new UsageError(`unknown kind ${target.kind}`);
    return k;
  };

  const links = async (target: ResolvedRef) =>
    recordLinks(graphOf(), need(target).read.log.kind.sourceName, target.id, kindName);

  const show = async (target: ResolvedRef, s: KindShowOptions) =>
    need(target).read.show(target.id, s);

  return {
    kinds,
    resolve: async (input, opts = {}) =>
      resolveRef(input, {
        kinds: await Promise.all(
          kinds.map(async (k) => ({
            name: k.entry.name,
            kind: await k.entry.loadKind(),
            context: k.read.context,
          })),
        ),
        ...(opts.narrow === undefined ? {} : { narrow: opts.narrow }),
        verb: opts.verb ?? "show",
      }),
    show,
    links,
    entry: async (target, s) => {
      const shown = await show(target, s);
      const record: RecordEntry = {
        kind: target.kind,
        id: target.id,
        display: target.display,
        title: shown.title,
        state: shown.state,
        scope: shown.scope,
        links: await links(target),
        warning: shown.header.warning,
        data: shown.data,
      };
      return { record, shown };
    },
    choose: (kind) => {
      if (kind === null) return kinds;
      const k = byName(kind);
      if (k === undefined) {
        const names = kinds.map((x) => x.entry.name);
        const have =
          names.length < 2
            ? names.join("")
            : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
        throw new UsageError(`unknown kind ${kind}; this repository has ${have}`);
      }
      return [k];
    },
    logs: (shown) => kinds.map((k) => k.read.entry(shown.get(k.entry.name) ?? new Set<string>())),
  };
}

/** How a link reads from the record it is shown on: its relation, or for a derived one the other way round. */
const BACKWARD: Readonly<Record<string, string>> = {
  implements: "implemented by",
  "part-of": "has part",
  "depends-on": "required by",
  "relates-to": "related from",
  refines: "refined by",
  supersedes: "superseded by",
  "duplicate-of": "duplicated by",
  "superseded-by": "supersedes",
};

/** The words for a link in a record's text. A relation that isn't listed reads `<relation> (incoming)`. */
export function relationWords(l: RecordLink): string {
  if (l.direction === "forward") return l.relation;
  return BACKWARD[l.relation] ?? `${l.relation} (incoming)`;
}

/** Relations that two records state of each other: one fact, whichever record's log holds it. */
const MIRROR: Readonly<Record<string, string>> = {
  supersedes: "superseded-by",
  "superseded-by": "supersedes",
};

/** The fact a link states of the record shown, `relation` and other end, whichever side states it. */
function factKey(l: RecordLink): string {
  const relation = l.direction === "backward" ? (MIRROR[l.relation] ?? null) : l.relation;
  const direction = relation === null ? l.direction : "forward";
  return [direction, relation ?? l.relation, l.kind, l.source, l.id].join("\0");
}

/** The record a text is of, so a link's stand-in that is that record isn't pointed at again. */
export interface RecordSelf {
  readonly kind: string;
  readonly id: string;
}

/** One link's other end, as a line of text: `?118 Title (open)`, and the record that stands for it. */
function endText(l: RecordLink, self?: RecordSelf): string {
  const name = l.source === null ? l.id : `${l.source}:${l.id}`;
  if (l.status !== "found") return `${l.display ?? name} (${l.status})`;
  const state = [l.state, l.resolution].filter((x) => x !== null && x !== "").join(", ");
  const head = [l.display ?? name, l.title].filter((x) => x !== null && x !== "").join(" ");
  const keeps = Object.entries(l.keeps).map(([k, v]) => `${k} ${String(v)}`);
  const s = l.stand_in;
  const stand =
    s === undefined ||
    (self !== undefined && s.source === null && s.kind === self.kind && s.id === self.id)
      ? ""
      : ` → ${s.display ?? s.id}${s.state === null ? "" : ` (${s.state})`}`;
  return `${head} (${state})${keeps.length === 0 ? "" : ` [${keeps.join(", ")}]`}${stand}`;
}

/** The `Links:` block of a record's text: one line per link, both directions; `""` when it has none. */
export function linksText(links: readonly RecordLink[], self?: RecordSelf): string {
  if (links.length === 0) return "";
  const words = links.map(relationWords);
  const width = Math.max(...words.map((w) => w.length));
  // A fact that both of its records state, such as `supersedes` and `superseded-by`, reads once.
  const seen = new Set<string>();
  const lines: string[] = [];
  links.forEach((l, i) => {
    const key = factKey(l);
    if (seen.has(key)) return;
    seen.add(key);
    lines.push(`  ${(words[i] ?? "").padEnd(width)}  ${endText(l, self)}`);
  });
  return `Links:\n${lines.join("\n")}\n`;
}

/**
 * A record's text: what its kind prints, which leads with the state header, then its links. Never
 * puts anything in front of the header, so SUPERSEDED, DUPLICATE, BLOCKED or CLOSED is read first.
 */
export function recordText(
  kindText: string,
  links: readonly RecordLink[],
  self?: RecordSelf,
): string {
  const block = linksText(links, self);
  const body = kindText.endsWith("\n") ? kindText : `${kindText}\n`;
  return block === "" ? body : `${body}\n${block}`;
}
