import { declareRelations, defineKind, type Kind, numberRefForm } from "@nikovirtala/ledger";
import {
  type DecisionView,
  formatDecisionNumber,
  parseDecisionNumber,
  project,
} from "./kind/project.js";
import { type DecisionState, reduce } from "./kind/reduce.js";
import { type AdrOptions, invariants, relate } from "./kind/rules.js";
import { type DecisionEvents, type DecisionStatus, decisionEvents } from "./kind/schemas.js";

export type { DecisionView } from "./kind/project.js";
export { formatDecisionNumber, parseDecisionNumber } from "./kind/project.js";
export type { DecisionState } from "./kind/reduce.js";
export type { AdrOptions, AdrSource, ForeignDecision } from "./kind/rules.js";
export {
  DECISION_STATUSES,
  type DecisionEvents,
  type DecisionStatus,
  type LinkRel,
  REF,
} from "./kind/schemas.js";

/** The relations a `linked` event can state, as its schema lists them. */
const LINK_RELS = ["relates-to", "refines", "depends-on"] as const;

/**
 * The decision kind (01:128–194), as imported by other tools through `@nikovirtala/adr/kind`.
 *
 * Decisions are proposed, then accepted (which freezes the body and earns a number on main),
 * rejected or withdrawn; accepted ones can be deprecated or superseded. This module imports only
 * `@nikovirtala/ledger` and `./kind/*`, so importing the kind never loads CLI or MCP code.
 */
export const adrKind: Kind<
  DecisionStatus,
  DecisionEvents,
  DecisionState,
  DecisionView,
  AdrOptions
> = defineKind<DecisionStatus, DecisionEvents, DecisionState, DecisionView, AdrOptions>({
  name: "decision",
  schema: "decision/v1",
  states: ["proposed", "accepted", "rejected", "withdrawn", "deprecated", "superseded"],
  events: decisionEvents,
  initial: "proposed",
  reduce,
  invariants,
  relate,
  project,
  body: { freezeOn: "accepted" },
  layout: { bodies: "decisions", events: "events" },
  defaultRoot: "docs/adr",
  sourceName: "adr",
  numbering: { on: "accepted", format: formatDecisionNumber, parse: parseDecisionNumber },
  // `ADR-12` names a decision in any shared verb; a bare `12` does too, and so does an issue's
  // (ARK-10 makes the pair a usage error there). ADR-0012 is `ADR-12` once spelled by number.
  refForms: [
    numberRefForm({
      name: "adr-number",
      category: "specific",
      pattern: /^adr-?0*([1-9][0-9]{0,8})$/i,
      samples: ["ADR-12", "adr-0012", "ADR12"],
      spell: (n) => `ADR-${n}`,
    }),
    numberRefForm({
      name: "bare-number",
      category: "bare-number",
      pattern: /^0*([1-9][0-9]{0,8})$/,
      samples: ["12", "0012"],
      spell: String,
    }),
  ],
  templates: {
    dir: "templates",
    nameField: "template",
    versionField: "template_version",
    lintIn: ["proposed"],
    lintOn: "accepted",
    requireSections: ["scope"],
  },
  // A deprecated decision's globs no longer have to match code (design 2b §4.8), and a proposed
  // one's may name code that doesn't exist yet: only accepted decisions' globs must match (?7).
  scope: { event: "scoped", activeIn: ["proposed", "accepted"], requireMatchIn: ["accepted"] },
  options: Object.freeze({ acceptRequiresHuman: true, sources: null }),
  // The links a decision has today, for ledger's relations layer; nothing reads this yet.
  // `supersedes` is what a proposal declares, `superseded-by` what the decision it replaces
  // records, and the second is the record that stands in.
  relations: declareRelations<DecisionEvents, DecisionState>()({
    relations: {
      "relates-to": { to: ["adr"] },
      refines: { to: ["adr"] },
      "depends-on": { to: ["adr"] },
      supersedes: { to: ["adr"] },
      "superseded-by": { to: ["adr"], max: 1 },
    },
    events: {
      proposed: {
        carries: ["supersedes"],
        add: (d) => (d.supersedes ?? []).map((to) => ({ rel: "supersedes", to })),
      },
      superseded: {
        carries: ["superseded-by"],
        add: (d) => [{ rel: "superseded-by", to: d.by }],
      },
      linked: { carries: [...LINK_RELS], add: (d) => [{ rel: d.rel, to: d.to }] },
    },
    standIn: "superseded-by",
    // A link may name this log as `adr:<id>`, a name no source may take (ADR-0035).
    prefix: true,
    // The link command writes the three relations of `linked`; adr has no event that unlinks.
    linkEvent: "linked",
    describe: (s) => ({ title: s.state?.title ?? "", resolution: null }),
  }),
});
