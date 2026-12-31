import type { Actor, FoldEvent } from "@nikovirtala/ledger";
import type { IssueEvents, Rel, Resolution } from "./schemas.js";

/** One current relation of an issue. */
export interface IssueLink {
  readonly to: string;
  readonly rel: Rel;
  /**
   * The event that made the link current: the first applied `linked` of this `(to, rel)` since it
   * was last absent, or the `opened` event for `opened.parent`.
   */
  readonly event: string;
  /**
   * What the latest event that stated this link kept besides its target, by field name: `phase`
   * for a link to a plan, and any field a later version adds (ARK-52). Left out when nothing was
   * kept, so every other issue's state is what it was. A later `linked` with the same `(to, rel)`
   * replaces it (ARK-57).
   */
  readonly keeps?: Readonly<Record<string, unknown>>;
}

/** An issue's own state, maintained by `reduce` over its applied events. */
export interface IssueState {
  /** `opened.data.title`; the view's title follows the body's heading. */
  readonly title: string;
  readonly template: { readonly name: string; readonly version: number };
  /** Of the current `closed` state; `null` while open or in progress. */
  readonly resolution: Resolution | null;
  /** The current `closed.of`, only when closed as a duplicate. */
  readonly duplicateOf: string | null;
  readonly closedBy: Actor | null;
  /** Current links in fold order, each `(to, rel)` once. */
  readonly links: readonly IssueLink[];
  /** The latest `assigned` set. */
  readonly assignees: readonly string[];
  /** The latest `labeled` set. */
  readonly labels: readonly string[];
  /** The latest `scoped` set. */
  readonly appliesTo: readonly string[];
  readonly comments: number;
  /** State-changing events only, in fold order. */
  readonly history: readonly { readonly type: string; readonly at: string }[];
  readonly openedAt: string;
  readonly closedAt: string | null;
  /** `at` of the latest state-changing event. */
  readonly stateAt: string;
}

/**
 * The fields of an event's data besides `own`, which are the ones a link keeps: `phase`, and
 * whatever a version this one doesn't know adds. `{}` when there are none.
 */
export function keptFields(
  data: object,
  own: readonly string[],
): Readonly<Record<string, unknown>> {
  return Object.fromEntries(Object.entries(data).filter(([name]) => !own.includes(name)));
}

/** The fields `opened` and `linked` have themselves; a link keeps the rest. */
export const OPENED_OWN: readonly string[] = ["title", "template", "template_version", "parent"];
export const LINKED_OWN: readonly string[] = ["to", "rel"];

/** `keeps` as the link states it: left out when empty. */
const keeping = (keeps: Readonly<Record<string, unknown>>) =>
  Object.keys(keeps).length === 0 ? {} : { keeps };

const EMPTY: IssueState = {
  title: "",
  template: { name: "", version: 0 },
  resolution: null,
  duplicateOf: null,
  closedBy: null,
  links: [],
  assignees: [],
  labels: [],
  appliesTo: [],
  comments: 0,
  history: [],
  openedAt: "",
  closedAt: null,
  stateAt: "",
};

/** Pure: the state after one applied event. The fold only passes events the machine allows. */
export function reduce(state: IssueState | null, e: FoldEvent<IssueEvents>): IssueState {
  const s = state ?? EMPTY;
  const changed = (extra: Partial<IssueState> = {}): IssueState => ({
    ...s,
    ...extra,
    history: [...s.history, { type: e.type, at: e.at }],
    stateAt: e.at,
  });
  switch (e.type) {
    case "opened": {
      const parent = e.data.parent;
      return changed({
        title: e.data.title,
        template: { name: e.data.template, version: e.data.template_version },
        links:
          parent === undefined
            ? []
            : [
                {
                  to: parent,
                  rel: "part-of" as const,
                  event: e.id,
                  ...keeping(keptFields(e.data, OPENED_OWN)),
                },
              ],
        openedAt: e.at,
      });
    }
    case "started":
    case "stopped":
      return changed();
    case "closed":
      return changed({
        resolution: e.data.resolution,
        duplicateOf: e.data.resolution === "duplicate" ? (e.data.of ?? null) : null,
        closedBy: e.actor,
        closedAt: e.at,
      });
    case "reopened":
      return changed({ resolution: null, duplicateOf: null, closedBy: null, closedAt: null });
    case "assigned":
      return { ...s, assignees: [...e.data.set] };
    case "labeled":
      return { ...s, labels: [...e.data.set] };
    case "scoped":
      return { ...s, appliesTo: [...e.data.set] };
    case "commented":
      return { ...s, comments: s.comments + 1 };
    case "linked": {
      const { to, rel } = e.data;
      const keeps = keptFields(e.data, LINKED_OWN);
      const at = s.links.findIndex((l) => l.to === to && l.rel === rel);
      if (at < 0) return { ...s, links: [...s.links, { to, rel, event: e.id, ...keeping(keeps) }] };
      // The link keeps its place and its first event; what it keeps is the later statement's (ARK-57).
      const { keeps: _earlier, ...link } = s.links[at] as IssueLink;
      return {
        ...s,
        links: s.links.map((l, i) => (i === at ? { ...link, ...keeping(keeps) } : l)),
      };
    }
    case "unlinked": {
      const { to, rel } = e.data;
      const links = s.links.filter((l) => !(l.to === to && l.rel === rel));
      return links.length === s.links.length ? s : { ...s, links };
    }
  }
}
