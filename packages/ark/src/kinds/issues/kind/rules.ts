import type {
  FoldedLog,
  FoldedSubject,
  ForeignSubject,
  KindFinding,
  KindLog,
  LinkProblem,
  ResolvedLink,
} from "@nikovirtala/ledger";
import { cycleMessage, issueGraphOver } from "./graph.js";
import type { IssueState } from "./reduce.js";
import { DECISION_LOG, ISSUES, PLAN_LOG, relationsOf } from "./relations.js";
import type { IssueEvents, IssueStatus } from "./schemas.js";

/** One subject of another log that references can name: ledger's `ForeignSubject`. */
export type { ForeignSubject };

/** Another log that qualified references (`<source>:<id>`) can name. */
export interface SourceLog {
  readonly kind: "issues" | "adr";
  /** The repository's own decision log (`adr`), always read. */
  readonly local: boolean;
  /** Known subjects; `null` when the log isn't read, so references into it aren't checked. */
  readonly subjects: ReadonlyMap<string, ForeignSubject> | null;
  /** A `[[sources]]` entry's cached commit; `null` for the local log or an uncached source. */
  readonly commit?: string | null;
}

/** Options of the issue kind's `invariants` and `relate` (`issues.toml`, plus the sources read). */
export interface IssueOptions {
  /** `[policy] close_requires_human`, default `false`. */
  readonly closeRequiresHuman: boolean;
  /** `[policy] mcp_can_close`, default `true`: whether agents may close issues at all. */
  readonly mcpCanClose: boolean;
  /** `[labels] exclusive`: label prefixes an issue can hold only one label of. */
  readonly exclusive: readonly string[];
  /** Other logs references can name; `null`: not read, so qualified references aren't checked. */
  readonly sources: ReadonlyMap<string, SourceLog> | null;
  /**
   * The repository's own logs of other kinds, folded (its decision log): links into them are
   * followed in the log. Without one, a `local` source in `sources` stands for it, as records.
   */
  readonly logs?: readonly KindLog[] | undefined;
}

export const DEFAULT_ISSUE_OPTIONS: IssueOptions = Object.freeze({
  closeRequiresHuman: false,
  mcpCanClose: true,
  exclusive: Object.freeze([]) as readonly string[],
  sources: null,
});

type Subject = FoldedSubject<IssueStatus, IssueState, IssueEvents>;
type Log = FoldedLog<IssueStatus, IssueState, IssueEvents>;

/** The part of a label before its first `:`, or `null` without one. */
export function labelPrefix(label: string): string | null {
  const at = label.indexOf(":");
  return at < 0 ? null : label.slice(0, at);
}

const blank = (reason: string | null | undefined) =>
  reason === undefined || reason === null || reason.trim() === "";
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort(cmp);
const RESOLUTION_WORDS: Readonly<Record<string, string>> = {
  done: "done",
  wontfix: "won't fix",
  duplicate: "a duplicate",
  obsolete: "obsolete",
};

/**
 * Per-subject rules (errors): every applied `closed` event's reason, `of` and agent policy; a
 * current link (or `closed.of`) naming the subject itself; and an exclusive label prefix held
 * twice in the current label set.
 */
export function invariants(subject: Subject, options: IssueOptions): readonly KindFinding[] {
  const out: KindFinding[] = [];
  const id = subject.id;
  const add = (rule: string, message: string, event: string) =>
    out.push({ severity: "error", rule, message, subject: id, event });

  for (const { event } of subject.applied) {
    if (event.type !== "closed") continue;
    const { resolution, of } = event.data;
    const as = RESOLUTION_WORDS[resolution] ?? resolution;
    if (resolution !== "done" && blank(event.reason)) {
      add("issue/reason-required", `closed as ${as} without a reason`, event.id);
    }
    if (of !== undefined && resolution !== "duplicate") {
      add(
        "issue/of-without-duplicate",
        `closed as ${as} with of ${of}; of is only for duplicates`,
        event.id,
      );
    }
    if (of !== undefined && of === id) {
      add("issue/self-reference", "closed as a duplicate of itself", event.id);
    }
    if (event.actor.kind === "agent") {
      const agent = event.actor.agent ?? event.actor.name;
      if (options.closeRequiresHuman || !options.mcpCanClose) {
        const key = options.closeRequiresHuman
          ? "close_requires_human = true needs a human"
          : "mcp_can_close = false forbids agent closes";
        add("issue/agent-closed", `closed as ${as} by agent ${agent}; ${key}`, event.id);
      }
      if (blank(event.reason)) {
        add(
          "issue/agent-reason-required",
          `closed as ${as} by agent ${agent} without a reason; an agent must say how the issue was done`,
          event.id,
        );
      }
    }
  }

  const state = subject.state;
  if (state !== null) {
    for (const link of state.links) {
      if (link.to === id) add("issue/self-reference", `${link.rel} links to itself`, link.event);
    }
    const exclusive = new Set(options.exclusive);
    const labeled = subject.applied.findLast((a) => a.event.type === "labeled")?.event.id;
    if (exclusive.size > 0 && labeled !== undefined) {
      const byPrefix = new Map<string, string[]>();
      for (const label of state.labels) {
        const p = labelPrefix(label);
        if (p !== null && exclusive.has(p)) byPrefix.set(p, [...(byPrefix.get(p) ?? []), label]);
      }
      for (const [prefix, labels] of [...byPrefix].sort(([a], [b]) => cmp(a, b))) {
        if (labels.length < 2) continue;
        add(
          "issue/label-exclusive",
          `labels ${sorted(labels).join(", ")} share the exclusive prefix ${prefix}`,
          labeled,
        );
      }
    }
  }
  return out;
}

/** The subject's current `closed` event id, when it is closed. */
function currentClosed(s: Subject): string | undefined {
  if (s.status !== "closed") return undefined;
  return s.applied.findLast((a) => a.event.type === "closed")?.event.id;
}

/** What a link's other end is called in a message: `a decision`, `an issue`. */
const KIND_WORDS: Readonly<Record<string, string>> = { adr: "a decision", issues: "an issue" };
const kindWords = (kind: string) => KIND_WORDS[kind] ?? `a ${kind}`;

/**
 * What issues says about a link into a kind that a relation names and the repository doesn't have.
 * It is the one place: ledger reports such a link as a target that isn't here, with no problem. A
 * link into the decision log of a repository that has none has always been an unknown source.
 */
function notHere(rel: string, to: string, kind: string): { rule: string; message: string } {
  return {
    rule: "issue/unknown-source",
    message:
      kind === DECISION_LOG
        ? `${rel} ${to}: no decision log in this repository (docs/adr)`
        : `${rel} ${to}: unknown source ${kind}; add a [[sources]] entry named ${kind}`,
  };
}

/** The finding for one link of `id`, or `null` when it is in order. The order of checks is issues'. */
function linkFinding(
  link: ResolvedLink,
  problem: LinkProblem | undefined,
  options: IssueOptions,
): (KindFinding & { related?: readonly string[] }) | null {
  const { to, rel, event } = link;
  const id = link.from.id;
  const error = (rule: string, message: string, related: readonly string[]): KindFinding => ({
    severity: "error",
    rule,
    message,
    subject: id,
    event,
    ...(related.length === 0 ? {} : { related }),
  });
  const t = link.target;
  const local = !to.includes(":");
  if (problem?.code === "self") return null;
  // `sources: null`: qualified references aren't checked, the decision log's included.
  if (!local && options.sources === null) return null;
  if (t.status === "not-here") {
    // A plan can't be looked up before a plan log exists (ARK-53). A relation that doesn't take
    // plans still reports it, as a target of the wrong kind.
    if (t.kind === PLAN_LOG && problem?.code !== "wrong-kind") return null;
    if (t.kind !== PLAN_LOG) {
      const { rule, message } = notHere(rel, to, t.kind);
      return error(rule, message, []);
    }
  }
  switch (problem?.code) {
    case "unknown-source":
      return error(
        "issue/unknown-source",
        `${rel} ${to}: unknown source ${problem.source}; add a [[sources]] entry named ${problem.source}`,
        [],
      );
    case "wrong-kind":
      return error(
        "issue/target-kind",
        `${rel} ${to}: ${rel} needs ${kindWords(problem.expected[0] ?? "")}, and ${to} is ${kindWords(problem.actual)}`,
        local ? [to] : [],
      );
    case "missing-target":
      return error(
        "issue/reference-missing",
        local
          ? `${rel} ${to}, which is not in the log`
          : `${rel} ${to}, which is not in source ${to.slice(0, to.indexOf(":"))}`,
        local ? [to] : [],
      );
    case "unfolded-target":
      return error(
        "issue/reference-missing",
        local
          ? `${rel} ${to}, which has no valid opened event`
          : `${rel} ${to}, which is not in source ${to.slice(0, to.indexOf(":"))}`,
        local ? [to] : [],
      );
    case undefined:
    case "unread-source":
    case "too-many":
      break;
  }
  // The decision a link names, as the warning reads it: its status, and the decision in force.
  if (t.status !== "found" || t.end.kind !== DECISION_LOG) return null;
  const { state, standIn } = t.end;
  if (rel === "implements" && state !== "accepted") {
    const source = to.slice(0, to.indexOf(":"));
    const inForce =
      state === "superseded" && standIn !== null && standIn.ended !== "cycle"
        ? standIn.chain.at(-1)
        : undefined;
    const effective =
      inForce === undefined ? "" : `; the decision in force is ${source}:${inForce}`;
    return {
      severity: "warning",
      rule: "issue/implements-unaccepted",
      message: `implements ${to}, which is ${state}${effective}`,
      subject: id,
      event,
    };
  }
  return null;
}

/**
 * Cross-subject rules over the whole log: missing references, unknown sources, target kinds,
 * duplicates of duplicates, cycles (one per strongly connected component), multiple parents
 * (errors), and `implements` to an unaccepted decision and closing with open work (warnings).
 * ledger follows the links (`relationsOf`); what is said about them, and in which order, is here.
 */
export function relate(log: Log, options: IssueOptions): readonly KindFinding[] {
  const out: KindFinding[] = [];
  const relations = relationsOf(log, options);
  const graph = issueGraphOver(log, relations);
  const push = (
    severity: "error" | "warning",
    rule: string,
    subject: string,
    message: string,
    event: string | undefined,
    related: readonly string[],
  ) =>
    out.push({
      severity,
      rule,
      message,
      subject,
      ...(event === undefined ? {} : { event }),
      ...(related.length === 0 ? {} : { related }),
    });

  // What ledger found wrong with a link, by record and link; `too-many` by record and relation.
  const problems = new Map<string, LinkProblem>();
  const tooMany = new Map<string, LinkProblem & { code: "too-many" }>();
  for (const p of relations.problems) {
    if (p.from.kind !== ISSUES) continue;
    if (p.code === "too-many") tooMany.set(`${p.from.id}\0${p.rel}`, p);
    else problems.set(`${p.from.id}\0${p.rel}\0${p.to}`, p);
  }

  for (const [id, s] of log.subjects) {
    const st = s.state;
    if (s.status === null || st === null) continue;
    const links = relations.forward(ISSUES, id);
    for (const link of links) {
      if (link.rel === "duplicate-of") continue;
      const f = linkFinding(link, problems.get(`${id}\0${link.rel}\0${link.to}`), options);
      if (f !== null) out.push(f);
    }

    const closed = currentClosed(s);
    const duplicate = links.find((l) => l.rel === "duplicate-of");
    if (closed !== undefined && duplicate !== undefined && duplicate.to !== id) {
      const of = duplicate.to;
      const p = problems.get(`${id}\0duplicate-of\0${of}`);
      if (p?.code === "missing-target" || p?.code === "unfolded-target") {
        const why =
          p.code === "missing-target"
            ? "which is not in the log"
            : "which has no valid opened event";
        push("error", "issue/reference-missing", id, `duplicate of ${of}, ${why}`, closed, [of]);
      }
      const next = relations.forward(ISSUES, of).find((l) => l.rel === "duplicate-of")?.to ?? null;
      if (duplicate.target.status === "found" && next !== null) {
        push(
          "error",
          "issue/duplicate-of-duplicate",
          id,
          `duplicate of ${of}, which is itself a duplicate of ${next}; close ${id} as a duplicate of ${next}`,
          closed,
          [of],
        );
      }
    }

    const parents = tooMany.get(`${id}\0part-of`);
    if (parents?.code === "too-many") {
      const names = sorted(parents.targets);
      push(
        "error",
        "issue/multiple-parents",
        id,
        `part of more than one issue: ${names.join(", ")}`,
        parents.event,
        names.filter((n) => !n.includes(":")),
      );
    }

    if (closed !== undefined) {
      const f = graph.fields(id);
      const open = (f?.children ?? []).filter((c) => log.subjects.get(c)?.status !== "closed");
      if (open.length > 0) {
        push(
          "warning",
          "issue/closed-with-open-children",
          id,
          `closed while its children ${open.join(", ")} are not closed`,
          closed,
          open,
        );
      }
      const blockers = f?.blocked_by_open ?? [];
      if (st.resolution === "done" && blockers.length > 0) {
        // The duplicates a dependency follows to an open blocker cause the warning too.
        const through = (f?.depends_on ?? []).flatMap((t) => {
          const c = graph.canonicalOf(t);
          return c !== null && blockers.includes(c) ? graph.duplicateChain(t) : [];
        });
        push(
          "warning",
          "issue/closed-with-open-dependencies",
          id,
          `closed as done while it depends on ${blockers.join(", ")}, which are not closed`,
          closed,
          sorted([...blockers, ...through]),
        );
      }
    }
  }

  for (const c of graph.cycles) {
    push("error", "issue/cycle", c.subject, cycleMessage(c), c.path[0]?.event, c.related);
  }
  return out;
}
