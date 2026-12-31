import { declareRelations, defineKind, type Kind, numberRefForm } from "@nikovirtala/ledger";
import {
  bodyTitle,
  formatIssueNumber,
  type IssueView,
  parseIssueNumber,
  project,
} from "./kind/project.js";
import { type IssueState, keptFields, LINKED_OWN, OPENED_OWN, reduce } from "./kind/reduce.js";
import { DEFAULT_ISSUE_OPTIONS, type IssueOptions, invariants, relate } from "./kind/rules.js";
import { type IssueEvents, type IssueStatus, issueEvents, RELS } from "./kind/schemas.js";

export {
  type DerivedFields,
  type GraphCycle,
  type GraphEdge,
  type IssueGraph,
  issueGraph,
} from "./kind/graph.js";
export {
  formatIssueNumber,
  type IssueView,
  type ProjectOptions,
  parseIssueNumber,
} from "./kind/project.js";
export type { IssueLink, IssueState } from "./kind/reduce.js";
export {
  DEFAULT_ISSUE_OPTIONS,
  type ForeignSubject,
  type IssueOptions,
  labelPrefix,
  type SourceLog,
} from "./kind/rules.js";
export {
  ISSUE_REF,
  ISSUE_STATES,
  type IssueEvents,
  type IssueStatus,
  LABEL,
  LOCAL_ID,
  RELS,
  RESOLUTIONS,
  type Rel,
  type Resolution,
} from "./kind/schemas.js";

/**
 * The issue kind (02 Event schema, State machine and invariants), as imported by other tools
 * through `@nikovirtala/issues/kind`.
 *
 * Issues are opened, started and stopped, closed with a resolution and reopened; no state is
 * terminal. The links between issues, and `implements` links into decision logs, are declared here
 * and followed by ledger's relation layer; what they mean (cycles, blocked, ready, the warning for
 * a decision that isn't accepted) is this kind's. This module imports only `@nikovirtala/ledger`
 * and `./kind/*`, so importing the kind never loads CLI or MCP code.
 */
export const issueKind: Kind<IssueStatus, IssueEvents, IssueState, IssueView, IssueOptions> =
  defineKind<IssueStatus, IssueEvents, IssueState, IssueView, IssueOptions>({
    name: "issue",
    schema: "issue/v1",
    states: ["open", "in-progress", "closed"],
    events: issueEvents,
    initial: "opened",
    reduce,
    invariants,
    relate,
    project,
    // ledger leaves the body to git; verify still requires the file.
    body: "mutable",
    layout: { bodies: "items", events: "events" },
    defaultRoot: "docs/issues",
    sourceName: "issues",
    numbering: { on: "opened", format: formatIssueNumber, parse: parseIssueNumber },
    // `?12` names an issue in any shared verb, and a bare `12` does too. The hint to write `?12`
    // quotes it, since an unquoted `?12` is a glob in zsh (ARK-49).
    refForms: [
      numberRefForm({
        name: "issue-number",
        category: "specific",
        pattern: /^\?0*([1-9][0-9]{0,8})$/,
        samples: ["?12", "?0012"],
        spell: (n) => `?${n}`,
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
      lintIn: ["open", "in-progress"],
      requireSections: ["done"],
    },
    // An open issue's globs may name code that doesn't exist yet (?7): only in-progress issues'
    // globs must match a tracked file.
    scope: {
      event: "scoped",
      activeIn: ["open", "in-progress"],
      requireMatchIn: ["in-progress"],
      keyword: "issue",
    },
    options: DEFAULT_ISSUE_OPTIONS,
    // The links an issue has, which ledger's relation layer follows for `relate`, the projection and
    // the views. A duplicate's `closed.of` is a link too: the issue it is closed as a duplicate of
    // stands in.
    relations: declareRelations<IssueEvents, IssueState>()({
      relations: {
        // `plan` is read before any version writes it (ARK-52, ARK-53, ARK-58): a link to a plan
        // keeps the phase, and without a plan log it is not here, which is no finding.
        "part-of": { to: ["issues", "plan"], max: 1, keeps: { plan: ["phase"] } },
        "depends-on": { to: ["issues"] },
        "relates-to": { to: ["issues", "plan"] },
        implements: { to: ["adr"] },
        "duplicate-of": { to: ["issues"], max: 1 },
      },
      events: {
        opened: {
          carries: ["part-of"],
          add: (d) =>
            d.parent === undefined
              ? []
              : [{ rel: "part-of", to: d.parent, keeps: keptFields(d, OPENED_OWN) }],
        },
        linked: {
          carries: [...RELS],
          add: (d) => [{ rel: d.rel, to: d.to, keeps: keptFields(d, LINKED_OWN) }],
        },
        unlinked: { carries: [...RELS], remove: (d) => [{ rel: d.rel, to: d.to }] },
        closed: {
          carries: ["duplicate-of"],
          clear: ["duplicate-of"],
          add: (d) =>
            d.resolution === "duplicate" && d.of !== undefined
              ? [{ rel: "duplicate-of", to: d.of }]
              : [],
        },
        reopened: { carries: [], clear: ["duplicate-of"] },
      },
      standIn: "duplicate-of",
      // The link and unlink commands write the four relations of `linked`; `duplicate-of` is set
      // by closing, and `part-of` can also be set by opening.
      linkEvent: "linked",
      unlinkEvent: "unlinked",
      describe: (s) => {
        const body = s.loaded.body;
        return {
          title:
            (body === null || body === undefined ? null : bodyTitle(body.bytes)) ??
            s.state?.title ??
            "",
          resolution: s.state?.resolution ?? null,
        };
      },
    }),
  });
