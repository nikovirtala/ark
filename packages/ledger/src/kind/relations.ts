import type { AnyKind, DataOf, EventDefs, FoldedSubject } from "./types.js";

/** A relation's or kind's name: lowercase words joined by hyphens. */
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** A field a link keeps besides its target. */
const FIELD = /^[a-z][a-z0-9_]*$/;
/** What a link always has, so a kept field can't take the name. */
const RESERVED_FIELDS: readonly string[] = ["to", "rel"];

/** One relation a kind's records may start. `K` is the type of the fields a link can keep. */
export interface RelationDef<K extends string = string> {
  /**
   * The kinds the relation may point at, by `Kind.sourceName` (`tasks`, `notes`). A kind named here
   * needn't be registered: a link to it is read, and reported as not here, until it is.
   */
  readonly to: readonly string[];
  /** The most links of this relation one record may have. Default: no limit. */
  readonly max?: number;
  /**
   * What a link keeps besides its target, per target kind: the data fields the link event carries
   * for it (a task's link to a plan keeps the phase). A kind not named keeps nothing.
   */
  readonly keeps?: Readonly<Record<string, readonly K[]>>;
}

/** One link as an event's `data` states it. */
export interface LinkRead<R extends string = string> {
  readonly rel: R;
  /** The target as written: an id, or `<source>:<id>`. */
  readonly to: string;
  /** The values of the fields the relation keeps for the target's kind. */
  readonly keeps?: Readonly<Record<string, unknown>>;
}

/** How one event type carries links. */
export interface LinkEventDef<D, R extends string = string> {
  /**
   * Every relation the event can add or remove, whatever its data. The reads may name only these.
   * `[]` for an event that only clears.
   */
  readonly carries: readonly R[];
  /** Relations the event empties before it adds, so a later event replaces what an earlier set. */
  readonly clear?: readonly R[];
  /** The links the event makes current. A link that is current already keeps its place. */
  add?(data: D): readonly LinkRead<R>[];
  /** The links the event ends. */
  remove?(data: D): readonly LinkRead<R>[];
}

/** What ledger shows of a record at the end of a link, besides what it knows itself. */
export interface RecordSummary {
  readonly title: string;
  /** How a closed record ended (a task's resolution); `null` when the kind has none. */
  readonly resolution: string | null;
}

/**
 * The relations of a kind, as `declareRelations` builds them and `KindDef.relations` takes them.
 * `defineKind` refuses what the types can't: see `relationsProblem`.
 */
export interface RelationDeclaration {
  /** Empty for a kind that only receives links. */
  readonly relations: Readonly<Record<string, RelationDef>>;
  /** Event type → how it carries links. Types that carry none are left out. */
  // biome-ignore lint/suspicious/noExplicitAny: `declareRelations` types each event's data
  readonly events: Readonly<Record<string, LinkEventDef<any, string>>>;
  /**
   * The relation whose target now stands for the record: a replaced note's `replaced-by`,
   * a duplicate's `duplicate-of`. It must allow one link (`max: 1`). Omitted: nothing stands in.
   */
  readonly standIn?: string;
  /**
   * Whether the kind's name (`Kind.sourceName`) may be written as the prefix of a link's target
   * (`notes:<id>`) to name a record of this kind in the same repository. Default `false`: a prefix
   * that names a kind that doesn't say so is looked up among the `[[sources]]` only, so a source
   * may take the name. Only kinds whose names no source may take say `true`.
   */
  readonly prefix?: boolean;
  /**
   * The event type of the verb that links: the relations it carries are the ones a person can
   * write with a link command (`writableRelations`). The others are set by other events (a
   * proposal that supersedes, a close as a duplicate). It must carry links and `add` them. A kind
   * with no such verb leaves it out and has no writable relation.
   */
  readonly linkEvent?: string;
  /**
   * The event type of the verb that unlinks. It must `remove` links, and carry only relations that
   * `linkEvent` carries. A kind with no such event leaves it out, and a record of it can't be
   * unlinked.
   */
  readonly unlinkEvent?: string;
  /** The title and resolution of one record. Pure; must not throw for a folded subject. */
  // biome-ignore lint/suspicious/noExplicitAny: the subject's state is the kind's own
  describe(subject: FoldedSubject<string, any, any>): RecordSummary;
}

/**
 * The names of the data fields of every event type of `E` that declares its data: what a link can
 * keep. An event type with open data (`eventType()` without a type) has none to name.
 */
type DataFields<E extends EventDefs<string>> = {
  [T in keyof E & string]: string extends keyof DataOf<E[T]> ? never : keyof DataOf<E[T]> & string;
}[keyof E & string];

/**
 * Declares the relations of a kind with `E`, the kind's event definitions, in mind:
 *
 * ```ts
 * declareRelations<typeof events, State>()({
 *   relations: { "part-of": { to: ["tasks"], max: 1 }, "depends-on": { to: ["tasks"] } },
 *   events: { opened: { carries: ["part-of"], add: (d) => d.parent === undefined ? [] : [...] } },
 *   linkEvent: "linked",
 *   describe: (subject) => ({ title: "…", resolution: null }),
 * });
 * ```
 *
 * Event names must be event types of `E`, `data` has the type of that event's data, and every
 * relation an event names (`carries`, `clear`, the reads) and `standIn` must be a declared relation,
 * and a kept field must be a data field of some event type: a typo is a compile error. What types
 * can't say, such as `max` or the form of a kept field's name, is refused when `defineKind` runs.
 * `relations` and `events` may be left out for a kind that only receives links.
 */
export function declareRelations<E extends EventDefs<string>, St = unknown>() {
  return <const R extends string = never, const K extends DataFields<E> = never>(declaration: {
    readonly relations?: { readonly [X in R]: RelationDef<K> };
    readonly events?: {
      readonly [T in keyof E & string]?: LinkEventDef<DataOf<E[T]>, NoInfer<R>>;
    };
    readonly standIn?: NoInfer<R>;
    readonly prefix?: boolean;
    readonly linkEvent?: keyof E & string;
    readonly unlinkEvent?: keyof E & string;
    describe(subject: FoldedSubject<string, St, E>): RecordSummary;
  }): RelationDeclaration =>
    ({
      ...declaration,
      relations: declaration.relations ?? {},
      events: declaration.events ?? {},
    }) as unknown as RelationDeclaration;
}

const list = (xs: readonly string[]) => xs.map((x) => JSON.stringify(x)).join(", ");

/**
 * The first problem with a relation declaration, or `null`: names, limits and kept fields that are
 * malformed, an event type the kind doesn't have, a relation that no event carries, and a stand-in
 * that may have more than one target.
 */
export function relationsProblem(
  decl: RelationDeclaration,
  eventTypes: ReadonlySet<string>,
): string | null {
  if (typeof decl.describe !== "function") return "relations.describe must be a function";
  if (decl.prefix !== undefined && typeof decl.prefix !== "boolean") {
    return "relations.prefix must be true or false";
  }
  const rels = Object.entries(decl.relations);
  const known = new Set(rels.map(([name]) => name));
  for (const [name, def] of rels) {
    const where = `relation ${JSON.stringify(name)}`;
    if (!NAME.test(name)) return `${where}: the name must match ${NAME.source}`;
    if (!Array.isArray(def.to) || def.to.length === 0) {
      return `${where}: to must name at least one kind`;
    }
    const bad = def.to.find((k) => typeof k !== "string" || !NAME.test(k));
    if (bad !== undefined) return `${where}: to names ${JSON.stringify(bad)}, not a kind name`;
    if (new Set(def.to).size !== def.to.length) return `${where}: to lists a kind twice`;
    if (def.max !== undefined && (!Number.isInteger(def.max) || def.max < 1)) {
      return `${where}: max must be a whole number of at least 1`;
    }
    for (const [kind, fields] of Object.entries(def.keeps ?? {})) {
      if (!def.to.includes(kind)) return `${where}: keeps names ${JSON.stringify(kind)}, not in to`;
      if (!Array.isArray(fields) || fields.length === 0) {
        return `${where}: keeps for ${JSON.stringify(kind)} must list at least one field`;
      }
      if (new Set(fields).size !== fields.length) {
        return `${where}: keeps for ${JSON.stringify(kind)} lists a field twice`;
      }
      const field = fields.find(
        (f) => typeof f !== "string" || !FIELD.test(f) || RESERVED_FIELDS.includes(f),
      );
      if (field !== undefined) {
        return `${where}: keeps for ${JSON.stringify(kind)} names ${JSON.stringify(field)}, which isn't a field name (${FIELD.source}, not ${list(RESERVED_FIELDS)})`;
      }
    }
  }

  const carried = new Set<string>();
  for (const [type, e] of Object.entries(decl.events)) {
    const where = `relations.events ${JSON.stringify(type)}`;
    if (!eventTypes.has(type)) return `${where} is not an event type`;
    if (!Array.isArray(e.carries)) return `${where}: carries must be a list of relations`;
    const unknown = [...e.carries, ...(e.clear ?? [])].filter((r) => !known.has(r));
    if (unknown.length > 0) return `${where} names undeclared relation ${list(unknown)}`;
    if (new Set(e.carries).size !== e.carries.length) return `${where}: carries lists one twice`;
    if (e.carries.length === 0 && (e.add !== undefined || e.remove !== undefined)) {
      return `${where} reads links but carries no relation`;
    }
    if (e.carries.length > 0 && e.add === undefined && e.remove === undefined) {
      return `${where} carries ${list(e.carries)} but neither adds nor removes a link`;
    }
    if (e.carries.length === 0 && (e.clear ?? []).length === 0) {
      return `${where} carries no relation and clears none`;
    }
    for (const r of e.carries) carried.add(r);
  }
  const unused = [...known].filter((r) => !carried.has(r));
  if (unused.length > 0) return `relation ${list(unused)} is carried by no event`;

  if (decl.standIn !== undefined) {
    const def = Object.hasOwn(decl.relations, decl.standIn)
      ? decl.relations[decl.standIn]
      : undefined;
    if (def === undefined) return `standIn ${JSON.stringify(decl.standIn)} is not a relation`;
    if (def.max !== 1) return `standIn ${JSON.stringify(decl.standIn)} must have max: 1`;
  }

  const verb = (field: "linkEvent" | "unlinkEvent", reads: "add" | "remove") => {
    const type = decl[field];
    if (type === undefined) return null;
    const e = Object.hasOwn(decl.events, type) ? decl.events[type] : undefined;
    if (e === undefined || e.carries.length === 0 || e[reads] === undefined) {
      return `${field} ${JSON.stringify(type)} is not an event type that carries links and reads them with \`${reads}\``;
    }
    return null;
  };
  const verbs = verb("linkEvent", "add") ?? verb("unlinkEvent", "remove");
  if (verbs !== null) return verbs;
  if (decl.unlinkEvent !== undefined) {
    if (decl.linkEvent === undefined) return "unlinkEvent needs a linkEvent";
    const link = new Set(decl.events[decl.linkEvent]?.carries);
    const extra = (decl.events[decl.unlinkEvent]?.carries ?? []).filter((r) => !link.has(r));
    if (extra.length > 0) {
      return `unlinkEvent ${JSON.stringify(decl.unlinkEvent)} carries ${list(extra)}, which linkEvent doesn't`;
    }
  }
  return null;
}

/**
 * The relations a person can write with a link command: those the kind's `linkEvent` carries, in
 * declaration order, none for a kind that has no such verb. With `o.to`, only the relations that
 * may point at a kind of that name (`Kind.sourceName`, registered or not).
 */
export function writableRelations(kind: AnyKind, o: { readonly to?: string } = {}): string[] {
  const decl = kind.def.relations;
  if (decl?.linkEvent === undefined) return [];
  const carried = new Set(decl.events[decl.linkEvent]?.carries);
  return Object.entries(decl.relations)
    .filter(([name, def]) => carried.has(name) && (o.to === undefined || def.to.includes(o.to)))
    .map(([name]) => name);
}
