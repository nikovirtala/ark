import type { AnyKind } from "@nikovirtala/ledger";
import type { KindEntry } from "../kinds.js";
import type { ResolvedRef } from "../refs.js";
import type { RecordSet } from "./record.js";

// What `ark link`, `ark unlink`, `ark_link` and `ark_unlink` check before a kind writes (ARK-7,
// ARK-13, ARK-33, ARK-58): the relation against what the starting kind declares, and the target
// against the kinds the relation points at. Everything is read from `Kind.def.relations` and from
// ledger's `writableRelations`, so this file names no kind and a new kind needs no edit here. The
// write itself is the starting kind's own (`KindEntry.writeLinkCli` and `writeLinkMcp`), with its
// own write document, attribution and policy.
//
// Like the verb files it imports types from other packages and nothing else; what it needs, it
// imports when a function runs.

/** `link` or `unlink`. */
export type LinkVerbName = "link" | "unlink";

/** What a person or an agent gives: the starting record, the target and, maybe, the relation. */
export interface LinkRequest {
  /** The starting record: an id or any form a kind declares. */
  readonly id: string;
  /** The target as written. */
  readonly to: string;
  /** `--rel`, or `rel`; `null` when not given. */
  readonly rel: string | null;
}

/** What the starting kind's writer is given, once the request is checked. */
export interface LinkWrite {
  readonly entry: KindEntry;
  /** The starting record's id. */
  readonly id: string;
  /** The target in the form the kind's writer takes. */
  readonly to: string;
  /** The relation; for `link` never `null`, for `unlink` `null` when not given. */
  readonly rel: string | null;
}

/** The name a kind gives the links of its records to a plan; a plan is read, never written (ARK-58). */
const PLAN = "plan";

/** A kind of the repository with the parts of its definition a check reads. */
interface Present {
  readonly entry: KindEntry;
  readonly kind: AnyKind;
  /** What a relation's `to` names (`Kind.sourceName`). */
  readonly sourceName: string;
  /** The `[[sources]]` of the kind's log, with the kind each holds, when it read any. */
  readonly sources: ReadonlyMap<string, { readonly kind: string }> | null;
}

/** `a`, `a and b`, `a, b and c`. */
function listed(items: readonly string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/**
 * Checks a request against the relations of the starting kind, resolves the target, and says what
 * to hand to the kind's writer. Throws `UsageError` (exit 2), with nothing written, for a ref that
 * names nothing or several records, a relation the starting kind doesn't declare or doesn't point
 * at the target's kind, a plan, a target with a part, and an unlink of a kind with no such event.
 */
export async function checkLink(
  set: RecordSet,
  verb: LinkVerbName,
  req: LinkRequest,
): Promise<LinkWrite> {
  const { UsageError, shellQuote, writableRelations } = await import("@nikovirtala/ledger");
  const present: readonly Present[] = set.kinds.map((k) => ({
    entry: k.entry,
    kind: k.read.log.kind,
    sourceName: k.read.log.kind.sourceName,
    sources: k.read.sources,
  }));
  const nameOf = (sourceName: string) =>
    present.find((p) => p.sourceName === sourceName)?.entry.name ?? sourceName;
  const named = (sourceNames: readonly string[]) => listed(sourceNames.map(nameOf));

  const from = await set.resolve(req.id, { verb });
  const start = present.find((p) => p.entry.name === from.kind);
  if (start === undefined) throw new UsageError(`unknown kind ${from.kind}`);
  const shown = shellQuote(from.display);
  if (from.part !== null) {
    throw new UsageError(
      `${shellQuote(req.id)} names a part of ${shown}; a link starts at a record, not at a part of one`,
    );
  }
  const to = req.to.trim();
  const toShown = (ref: ResolvedRef) => shellQuote(ref.display);

  /** The target as the starting kind's writer takes it: its own ids bare, another kind's as `<kind>:<id>`. */
  const written = (target: Present, id: string) =>
    target === start ? id : `${target.sourceName}:${id}`;

  /** A target with a part: no relation keeps one yet. */
  const refusePart = (what: string) =>
    new UsageError(
      `${what} names a part of a record; no relation keeps a part yet, so ${verb} takes the record alone`,
    );

  /** ARK-13: the relation doesn't point at this kind. Names what it allows and what does. */
  const wrongKind = (rel: string, allowed: readonly string[], target: Present, what: string) => {
    const toward = writableRelations(start.kind, { to: target.sourceName });
    const other =
      toward.length === 0
        ? `${start.entry.name} declares no relation toward ${target.entry.name}`
        : `from ${start.entry.name} to ${target.entry.name} you can write ${listed(toward)}`;
    return new UsageError(
      `${rel} from ${start.entry.name} points at ${named(allowed)}, and ${what} is in ${target.entry.name}; ${other}`,
    );
  };

  const declared = start.kind.def.relations;

  if (verb === "unlink") {
    const event = declared?.unlinkEvent;
    if (declared === undefined || event === undefined) {
      throw new UsageError(
        `${start.entry.name} has no event that removes a link, so ${shown} can't be unlinked`,
      );
    }
    const carried = declared.events[event]?.carries ?? [];
    if (req.rel !== null && !carried.includes(req.rel)) {
      throw new UsageError(
        `unknown relation ${req.rel}; ${start.entry.name} can remove ${listed(carried)}`,
      );
    }
    // A target with a `:` (`plan:<id>`, `adr:<id>`, `<source>:<id>`) is a stored one, and the
    // kind's writer finds it as it is stored, so a dangling or plan link can always be removed.
    if (to.includes(":")) return { entry: start.entry, id: from.id, to, rel: req.rel };
    // A stored target of the record's own log, even one that names no record any more.
    const stored = (await set.links(from)).some(
      (l) =>
        l.direction === "forward" &&
        l.source === null &&
        l.kind === start.entry.name &&
        l.id === to &&
        (req.rel === null || l.relation === req.rel),
    );
    if (stored) return { entry: start.entry, id: from.id, to, rel: req.rel };
    const pointed = new Set(
      (req.rel === null ? carried : [req.rel]).flatMap((r) => declared.relations[r]?.to ?? []),
    );
    const narrow = present.filter((p) => pointed.has(p.sourceName));
    if (narrow.length === 0) {
      throw new UsageError(`no record of ${named([...pointed])} to unlink from ${shown}`);
    }
    const target = await set.resolve(to, { narrow: narrow.map((p) => p.entry.name), verb });
    if (target.part !== null) throw refusePart(shellQuote(to));
    const home = present.find((p) => p.entry.name === target.kind) ?? start;
    return { entry: start.entry, id: from.id, to: written(home, target.id), rel: req.rel };
  }

  const rel = req.rel ?? "relates-to";
  const writable = writableRelations(start.kind);
  const relDef = writable.includes(rel) ? declared?.relations[rel] : undefined;
  if (relDef === undefined) {
    throw new UsageError(
      writable.length === 0
        ? `${start.entry.name} declares no relation that a link can write; ${shown} can't be linked`
        : `${start.entry.name} doesn't declare ${rel}; a link from ${start.entry.name} can write ${listed(writable)}`,
    );
  }
  // A plan is read and never written, under every relation (ARK-58), whatever follows the prefix.
  if (to.startsWith(`${PLAN}:`)) {
    throw new UsageError(
      `${shellQuote(to)} is a plan; this version reads links to plans but does not write them yet`,
    );
  }

  const at = to.indexOf(":");
  if (at >= 0) {
    const prefix = to.slice(0, at);
    const rest = to.slice(at + 1);
    const home = present.find((p) => p.sourceName === prefix && p.kind.def.relations?.prefix);
    if (home !== undefined) {
      if (!relDef.to.includes(home.sourceName))
        throw wrongKind(rel, relDef.to, home, shellQuote(to));
      if (rest.includes("/")) throw refusePart(shellQuote(to));
      const target = await set.resolve(rest, { narrow: [home.entry.name], verb });
      if (target.part !== null) throw refusePart(shellQuote(to));
      return { entry: start.entry, id: from.id, to: written(home, target.id), rel };
    }
    // `<source>:<id>`: the starting kind's writer knows the sources, and the cached notes.
    const source = start.sources?.get(prefix);
    if (source !== undefined && !relDef.to.includes(source.kind)) {
      const other = present.find((p) => p.sourceName === source.kind);
      const toward = writableRelations(start.kind, { to: source.kind });
      throw new UsageError(
        `${rel} from ${start.entry.name} points at ${named(relDef.to)}, and source ${prefix} holds ${nameOf(source.kind)}; ${
          toward.length === 0
            ? `${start.entry.name} declares no relation toward ${other?.entry.name ?? nameOf(source.kind)}`
            : `from ${start.entry.name} to ${nameOf(source.kind)} you can write ${listed(toward)}`
        }`,
      );
    }
    return { entry: start.entry, id: from.id, to, rel };
  }

  // A bare ref: the relation narrows the kinds it is looked up in before a bare number is ambiguous.
  const targets = present.filter((p) => relDef.to.includes(p.sourceName));
  let target: ResolvedRef;
  try {
    if (targets.length === 0) throw new UsageError(`no record of ${named(relDef.to)} to link to`);
    target = await set.resolve(to, { narrow: targets.map((p) => p.entry.name), verb });
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    // Nothing in the kinds the relation points at: the ref may name a record of another kind.
    const elsewhere = await set.resolve(to, { verb }).catch((e: unknown) => {
      if (e instanceof UsageError) return null;
      throw e;
    });
    const home =
      elsewhere === null ? undefined : present.find((p) => p.entry.name === elsewhere.kind);
    if (elsewhere !== null && home !== undefined && !relDef.to.includes(home.sourceName)) {
      throw wrongKind(rel, relDef.to, home, toShown(elsewhere));
    }
    throw err;
  }
  const home = present.find((p) => p.entry.name === target.kind) ?? start;
  if (home.sourceName === PLAN) {
    throw new UsageError(
      `${toShown(target)} is a plan; this version reads links to plans but does not write them yet`,
    );
  }
  if (target.part !== null) throw refusePart(toShown(target));
  return { entry: start.entry, id: from.id, to: written(home, target.id), rel };
}
