import { defineKind, eventType } from "../kind/define.js";
import { declareRelations } from "../kind/relations.js";

/*
 * Two kinds that link each other, for the tests of the relations layer. `tasks` start the relations
 * a task tracker has (a parent, dependencies, a duplicate that stands in for another); `notes`
 * start a citation and are replaced by another note. A task's `implements` may point at a plan,
 * which no kind here defines.
 */

const REF = "^(?:[a-z][a-z0-9-]*:)?[0-9a-hjkmnp-tv-z]{8}$";
const ref = { type: "string", pattern: REF } as const;

export const TASK_RELS = ["part-of", "depends-on", "implements"] as const;
export type TaskRel = (typeof TASK_RELS)[number];

const taskEvents = {
  created: eventType<{ title: string; parent?: string }>()({
    data: {
      type: "object",
      required: ["title"],
      properties: { title: { type: "string", minLength: 1 }, parent: ref },
    },
    allowedIn: [],
    to: "open",
  }),
  linked: eventType<{
    to: string;
    rel: TaskRel;
    phase?: string;
    weight?: string;
    label?: string;
  }>()({
    data: {
      type: "object",
      required: ["to", "rel"],
      properties: {
        to: ref,
        rel: { enum: [...TASK_RELS] },
        phase: { type: "string" },
        weight: { type: "string" },
        label: { type: "string" },
      },
    },
    allowedIn: "any",
    to: null,
  }),
  unlinked: eventType<{ to: string; rel: TaskRel }>()({
    data: {
      type: "object",
      required: ["to", "rel"],
      properties: { to: ref, rel: { enum: [...TASK_RELS] } },
    },
    allowedIn: "any",
    to: null,
  }),
  closed: eventType<{ of?: string }>()({
    data: { type: "object", properties: { of: ref } },
    allowedIn: ["open"],
    to: "closed",
  }),
  reopened: eventType()({ data: { type: "object" }, allowedIn: ["closed"], to: "open" }),
} as const;

export interface TaskState {
  readonly title: string;
  readonly resolution: "done" | "duplicate" | null;
}

/** A task: opened with an optional parent, linked and unlinked, closed (as a duplicate with `of`). */
export const taskKind = defineKind({
  name: "task",
  schema: "task/v1",
  states: ["open", "closed"],
  events: taskEvents,
  initial: "created",
  reduce: (state: TaskState | null, e): TaskState => {
    const s = state ?? { title: "", resolution: null };
    switch (e.type) {
      case "created":
        return { ...s, title: e.data.title };
      case "closed":
        return { ...s, resolution: e.data.of === undefined ? "done" : "duplicate" };
      case "reopened":
        return { ...s, resolution: null };
      default:
        return s;
    }
  },
  project: (subject) => ({ id: subject.id, status: subject.status }),
  body: "none",
  layout: { bodies: null, events: "events" },
  defaultRoot: "log/tasks",
  sourceName: "tasks",
  numbering: { on: "created", format: (n) => `T-${n}`, parse: () => null },
  options: undefined,
  relations: declareRelations<typeof taskEvents, TaskState>()({
    relations: {
      "part-of": { to: ["tasks"], max: 1 },
      "depends-on": { to: ["tasks", "notes", "tags"] },
      implements: { to: ["notes", "plan"], keeps: { plan: ["phase"] } },
      "duplicate-of": { to: ["tasks"], max: 1 },
    },
    events: {
      created: {
        carries: ["part-of"],
        add: (d) => (d.parent === undefined ? [] : [{ rel: "part-of", to: d.parent }]),
      },
      linked: {
        carries: [...TASK_RELS],
        // What the link states, in the order of this list: not sorted, so a test can tell.
        add: (d) => {
          const stated = { weight: d.weight, phase: d.phase, label: d.label };
          const keeps = Object.fromEntries(
            Object.entries(stated).filter(([, v]) => v !== undefined),
          );
          return [{ rel: d.rel, to: d.to, keeps }];
        },
      },
      unlinked: { carries: [...TASK_RELS], remove: (d) => [{ rel: d.rel, to: d.to }] },
      closed: {
        carries: ["duplicate-of"],
        clear: ["duplicate-of"],
        add: (d) => (d.of === undefined ? [] : [{ rel: "duplicate-of", to: d.of }]),
      },
      reopened: { carries: [], clear: ["duplicate-of"] },
    },
    standIn: "duplicate-of",
    prefix: true,
    linkEvent: "linked",
    unlinkEvent: "unlinked",
    describe: (s) => ({ title: s.state?.title ?? "", resolution: s.state?.resolution ?? null }),
  }),
});

const noteEvents = {
  written: eventType<{ title: string }>()({
    data: {
      type: "object",
      required: ["title"],
      properties: { title: { type: "string", minLength: 1 } },
    },
    allowedIn: [],
    to: "live",
  }),
  cited: eventType<{ to: string }>()({
    data: { type: "object", required: ["to"], properties: { to: ref } },
    allowedIn: "any",
    to: null,
  }),
  retired: eventType<{ by: string }>()({
    data: { type: "object", required: ["by"], properties: { by: ref } },
    allowedIn: ["live"],
    to: "retired",
  }),
  revived: eventType()({ data: { type: "object" }, allowedIn: ["retired"], to: "live" }),
} as const;

/** A note: written, cited by link, retired in favour of another note, revived. */
export const noteKind = defineKind({
  name: "note",
  schema: "note/v1",
  states: ["live", "retired"],
  events: noteEvents,
  initial: "written",
  reduce: (state: { readonly title: string } | null, e) =>
    e.type === "written" ? { title: e.data.title } : (state ?? { title: "" }),
  project: (subject) => ({ id: subject.id, status: subject.status }),
  body: "none",
  layout: { bodies: null, events: "events" },
  defaultRoot: "log/notes",
  sourceName: "notes",
  // Numbered when first cited, an event that isn't the first, so a number alone shows nothing.
  numbering: { on: "cited", format: (n) => `N-${n}`, parse: () => null },
  options: undefined,
  relations: declareRelations<typeof noteEvents, { readonly title: string }>()({
    relations: {
      cites: { to: ["tasks", "notes"] },
      "replaced-by": { to: ["notes"], max: 1 },
    },
    events: {
      cited: { carries: ["cites"], add: (d) => [{ rel: "cites", to: d.to }] },
      retired: {
        carries: ["replaced-by"],
        clear: ["replaced-by"],
        add: (d) => [{ rel: "replaced-by", to: d.by }],
      },
      revived: { carries: [], clear: ["replaced-by"] },
    },
    standIn: "replaced-by",
    prefix: true,
    linkEvent: "cited",
    describe: (s) => ({ title: s.state?.title ?? "", resolution: null }),
  }),
});

const tagEvents = {
  made: eventType<{ name: string }>()({
    data: {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string", minLength: 1 } },
    },
    allowedIn: [],
    to: "on",
  }),
} as const;

/** A tag: starts no link and is only linked to, so it declares how to describe a record, nothing else. */
export const tagKind = defineKind({
  name: "tag",
  schema: "tag/v1",
  states: ["on"],
  events: tagEvents,
  initial: "made",
  reduce: (_state: { readonly name: string } | null, e) => ({ name: e.data.name }),
  project: (subject) => ({ id: subject.id }),
  body: "none",
  layout: { bodies: null, events: "events" },
  defaultRoot: "log/tags",
  sourceName: "tags",
  options: undefined,
  relations: declareRelations<typeof tagEvents, { readonly name: string }>()({
    prefix: true,
    describe: (s) => ({ title: s.state?.name ?? "", resolution: null }),
  }),
});
