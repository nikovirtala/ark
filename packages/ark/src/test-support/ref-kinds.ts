/**
 * Test-only: the kinds of `refs.ts` without a repository: real adr and issues definitions over
 * hand-made logs, and an example `plan` kind with a free name, a record with a part and a record
 * of another kind, as the plan kind will declare them.
 */
import {
  type AnyKind,
  defineKind,
  type Numbering,
  type RefContext,
  type RefForm,
  type RefResolution,
} from "@nikovirtala/ledger";
import { adrKind } from "../kinds/adr/kind.js";
import { issueKind } from "../kinds/issues/kind.js";
import type { KindForms, RefKind } from "../refs.js";

/** A log's numbers: `{ 12: "k3f9q8a1" }`. */
export function numbersOf(entries: Readonly<Record<number, string>>): Numbering {
  const pairs = Object.entries(entries).map(([n, id]) => [Number(n), id] as const);
  return {
    available: true,
    reason: null,
    ref: "refs/heads/main",
    commit: null,
    byId: new Map(pairs.map(([n, id]) => [id, n])),
    byNumber: new Map(pairs),
  };
}

/** The log of one kind: its subjects, their numbers (none: unavailable) and their states. */
export function contextOf(o: {
  readonly ids: readonly string[];
  readonly numbers?: Numbering;
  readonly states?: Readonly<Record<string, unknown>>;
}): RefContext {
  return {
    subjects: new Set(o.ids),
    numbering: o.numbers ?? { available: false, byId: new Map(), byNumber: new Map() },
    state: (id) => o.states?.[id] ?? null,
  };
}

export const refKind = (name: string, kind: AnyKind, context: RefContext): RefKind => ({
  name,
  kind,
  context,
});

/** A kind that has nothing but a name, a state and its ref forms. */
export function kindWith(name: string, refForms: readonly RefForm[]): AnyKind {
  return defineKind({
    name,
    schema: `${name}/v1`,
    states: ["open"],
    events: { opened: { data: { type: "object" }, allowedIn: [], to: "open" } },
    initial: "opened",
    reduce: () => null,
    project: (s: { readonly id: string }) => s.id,
    body: "none",
    layout: { bodies: null, events: "events" },
    defaultRoot: `docs/${name}`,
    options: undefined,
    refForms,
  } as never) as AnyKind;
}

/** A specific form for tests: `pattern` and what it resolves to. */
export const formOf = (
  name: string,
  category: RefForm["category"],
  pattern: RegExp,
  samples: readonly string[],
  resolve: (input: string, ctx: RefContext) => RefResolution = () => ({
    ok: false,
    reason: "not-found",
  }),
): RefForm => ({
  name,
  category,
  pattern,
  samples,
  resolve,
  formatHint: (r) => r.display,
});

/** What a plan's state holds in the example: its name, and the issue of each task. */
export interface PlanState {
  readonly name: string;
  readonly tasks: Readonly<Record<string, string>>;
}

const PLAN_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PLAN_PHASE = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/([1-9][0-9]*)$/;
const PLAN_TASK = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/([1-9][0-9]*\.[1-9][0-9]*)$/;

const planNamed = (ctx: RefContext, name: string | undefined): string | undefined =>
  [...ctx.subjects].find((id) => (ctx.state(id) as PlanState | null)?.name === name);

/** The forms the plan kind will declare: a free name, a record and a part, and another kind's record. */
export const PLAN_FORMS: readonly RefForm[] = [
  formOf("plan-name", "free-name", PLAN_NAME, ["session-views"], (input, ctx) => {
    const id = planNamed(ctx, input);
    return id === undefined ? { ok: false, reason: "not-found" } : { ok: true, target: { id } };
  }),
  formOf("plan-phase", "specific", PLAN_PHASE, ["session-views/2"], (input, ctx) => {
    const m = PLAN_PHASE.exec(input);
    const id = planNamed(ctx, m?.[1]);
    return id === undefined || m?.[2] === undefined
      ? { ok: false, reason: "not-found" }
      : { ok: true, target: { id, part: m[2] } };
  }),
  formOf("plan-task", "specific", PLAN_TASK, ["session-views/2.4"], (input, ctx) => {
    const m = PLAN_TASK.exec(input);
    const id = planNamed(ctx, m?.[1]);
    const issue = id === undefined ? undefined : (ctx.state(id) as PlanState).tasks[m?.[2] ?? ""];
    return issue === undefined
      ? { ok: false, reason: "not-found" }
      : { ok: true, target: { kind: "issues", id: issue } };
  }),
];

export const planKind: AnyKind = kindWith("plan", PLAN_FORMS);

/** adr's and issues' real forms, in the shape the two checks take. */
export const realForms: readonly KindForms[] = [
  { name: "adr", forms: adrKind.def.refForms ?? [] },
  { name: "issues", forms: issueKind.def.refForms ?? [] },
];

/** ADR-0012 and ?12 exist, with their numbers (the worked example "A bare number"). */
export const ADR_12 = "k3f9q8a1";
export const ISSUE_12 = "m7c2x9dw";
export const PLAN_ID = "p4n8b2tz";
export const TASK_ISSUE = "q5v6w7xy";

export const adrOf12 = refKind(
  "adr",
  adrKind,
  contextOf({ ids: [ADR_12], numbers: numbersOf({ 12: ADR_12 }) }),
);
export const issuesOf12 = refKind(
  "issues",
  issueKind,
  contextOf({ ids: [ISSUE_12, TASK_ISSUE], numbers: numbersOf({ 12: ISSUE_12, 4: TASK_ISSUE }) }),
);
export const planOfViews = refKind(
  "plan",
  planKind,
  contextOf({
    ids: [PLAN_ID],
    states: {
      [PLAN_ID]: { name: "session-views", tasks: { "2.4": TASK_ISSUE } } satisfies PlanState,
    },
  }),
);
