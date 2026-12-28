import { isSubjectId } from "../identity/ids.js";
import { isSourceName } from "./config.js";

/** One log that a qualified reference can name, as far as `checkReference` reads it. */
export interface SourceEntry<V> {
  /** The subjects of the log; `null` when it isn't read, so references into it aren't checked. */
  readonly subjects: ReadonlyMap<string, V> | null;
}

/** The two parts of a `<source>:<id>` reference, split at the first `:`. */
export interface Qualified {
  readonly source: string;
  readonly id: string;
  /** Whether `id` is a subject id (`isSubjectId`). Not part of the order of results. */
  readonly idValid: boolean;
}

/** What `checkReference` found. Only the qualified results carry `source`, `id` and `idValid`. */
export type ReferenceCheck<V, T extends SourceEntry<V>> =
  | { readonly result: "local-missing" }
  | { readonly result: "local-unfolded" }
  | { readonly result: "found-local" }
  | ({ readonly result: "malformed-source" } & Qualified)
  | ({ readonly result: "unknown-source" } & Qualified)
  | ({ readonly result: "unchecked"; readonly log: T | null } & Qualified)
  | ({ readonly result: "not-in-source"; readonly log: T } & Qualified)
  | ({ readonly result: "found"; readonly log: T; readonly subject: V } & Qualified);

/**
 * Classifies a reference to a subject: a local id, or `<source>:<id>` naming a log in `sources`.
 * A pure function over what the caller passes; what a prefix means comes from `sources`, and the
 * caller words every message.
 *
 * - No `:`: `local-missing` when `local.has(ref)` is false, `local-unfolded` when it is true but
 *   `local.folded(ref)` is false, else `found-local`.
 * - Otherwise the reference is split at the first `:`, and, in this order: `sources === null`
 *   gives `unchecked` with a `null` log, before the source name is looked at; a source part that
 *   isn't a source name (`isSourceName`) gives `malformed-source`; a name not in `sources` gives
 *   `unknown-source`; a log whose `subjects` is `null` gives `unchecked` with that log; else
 *   `found` with the subject, or `not-in-source`.
 *
 * Every qualified result says whether the id part is a subject id, so a caller that reports a bad
 * id part before or after the source checks can pick its own place.
 */
export function checkReference<V, T extends SourceEntry<V>>(
  ref: string,
  o: {
    readonly local: {
      has(id: string): boolean;
      folded(id: string): boolean;
    };
    readonly sources: ReadonlyMap<string, T> | null;
  },
): ReferenceCheck<V, T> {
  const at = ref.indexOf(":");
  if (at < 0) {
    if (!o.local.has(ref)) return { result: "local-missing" };
    return { result: o.local.folded(ref) ? "found-local" : "local-unfolded" };
  }
  const source = ref.slice(0, at);
  const id = ref.slice(at + 1);
  const q: Qualified = { source, id, idValid: isSubjectId(id) };
  if (o.sources === null) return { result: "unchecked", log: null, ...q };
  if (!isSourceName(source)) return { result: "malformed-source", ...q };
  const log = o.sources.get(source);
  if (log === undefined) return { result: "unknown-source", ...q };
  if (log.subjects === null) return { result: "unchecked", log, ...q };
  if (!log.subjects.has(id)) return { result: "not-in-source", log, ...q };
  return { result: "found", log, subject: log.subjects.get(id) as V, ...q };
}
