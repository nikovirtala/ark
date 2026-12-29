import { KindDefinitionError } from "../errors.js";
import type { RelationDeclaration } from "../kind/relations.js";
import type { AppliedEvent, EventDefs } from "../kind/types.js";

/** One current link of one record, as its events left it. */
export interface Link {
  readonly rel: string;
  /** The target as written: an id, or `<source>:<id>`. */
  readonly to: string;
  /** What the latest event that stated this link kept, by field name; `{}` when nothing. */
  readonly keeps: Readonly<Record<string, unknown>>;
  /** The first event that made the link current since it was last absent. */
  readonly event: string;
}

const NO_KEEPS: Readonly<Record<string, unknown>> = Object.freeze({});

/**
 * The links a record has now, in the order they became current. Replays `applied`, the events the
 * fold applied, through the declaration: an event first clears the relations it `clear`s, then
 * ends the links it `remove`s, then makes the links it `add`s current. A link that is current
 * already keeps its place and its event, and takes the `keeps` of the later statement. A read that
 * names a relation the event doesn't `carry` is a wrong declaration: it throws
 * `KindDefinitionError` (naming `kind`) when it happens, rather than dropping the link.
 */
export function currentLinks(
  kind: string,
  decl: RelationDeclaration,
  applied: readonly AppliedEvent<string, EventDefs<string>>[],
): readonly Link[] {
  let links: Link[] = [];
  for (const { event } of applied) {
    const def = Object.hasOwn(decl.events, event.type) ? decl.events[event.type] : undefined;
    if (def === undefined) continue;
    const carries = new Set(def.carries);
    const checked = <T extends { readonly rel: string }>(reads: readonly T[]): readonly T[] => {
      for (const r of reads) {
        if (carries.has(r.rel)) continue;
        throw new KindDefinitionError(
          kind,
          `kind ${kind}: the reads of event type ${JSON.stringify(event.type)} give relation ${JSON.stringify(r.rel)}, which it doesn't carry`,
        );
      }
      return reads;
    };
    const clear = def.clear ?? [];
    if (clear.length > 0) links = links.filter((l) => !clear.includes(l.rel));
    for (const r of checked(def.remove?.(event.data) ?? [])) {
      links = links.filter((l) => !(l.rel === r.rel && l.to === r.to));
    }
    for (const r of checked(def.add?.(event.data) ?? [])) {
      const keeps = r.keeps === undefined ? NO_KEEPS : Object.freeze({ ...r.keeps });
      const at = links.findIndex((l) => l.rel === r.rel && l.to === r.to);
      if (at < 0) links.push({ rel: r.rel, to: r.to, keeps, event: event.id });
      else links[at] = { ...(links[at] as Link), keeps };
    }
  }
  return links;
}
