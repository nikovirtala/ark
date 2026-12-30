import type { ForeignSubject } from "@nikovirtala/ledger";
import { adrKind, type DecisionView, parseDecisionNumber } from "../adr/kind.js";

/**
 * The one module of issues' library that names the kinds an issue can link to, and imports them.
 * Everything else reads what it needs from here as data that any kind has, so that adding or moving
 * a kind changes this file and nothing else. The package's list of kinds is src/kinds.ts, which a kind
 * may not import; reading these from it is issue 18283mdp.
 */

/** What issues needs of a kind that its links can name. */
export interface LinkKind<V, K> {
  /** The kind itself, to fold and project its log. */
  readonly kind: K;
  /** `Kind.sourceName`: a link's prefix, and the name the relation layer knows it by. */
  readonly name: string;
  /** Where its log is when its config doesn't say. */
  readonly defaultRoot: string;
  /** The tool whose config names its log: `<name>.toml`, and the `[log]` keys of the file. */
  readonly configName: string;
  /** How a person's number for one of its records reads (`ADR-31`, `31`), `null` when it doesn't. */
  parseNumber(text: string): number | null;
  /** What a source or a link's end keeps of one of its projected records. */
  foreign(view: V): ForeignSubject;
}

/** The decisions of the repository's own log, and of `[[sources]]` of kind `adr`. */
export const DECISIONS: LinkKind<DecisionView, typeof adrKind> = {
  kind: adrKind,
  name: adrKind.sourceName,
  defaultRoot: adrKind.def.defaultRoot,
  configName: "adr",
  parseNumber: parseDecisionNumber,
  foreign: (v) => ({
    status: v.status,
    display: v.display,
    title: v.title,
    effective: v.effective,
  }),
};

export type { DecisionView };
