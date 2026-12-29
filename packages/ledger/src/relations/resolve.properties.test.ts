import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AnyKind } from "../kind/types.js";
import { noteKind, TASK_RELS, taskKind } from "../testing/relation-kinds.js";
import {
  foldEvents,
  type StepSpec,
  type SubjectSpec,
  specEvents,
} from "../testing/relation-logs.js";
import {
  type RelationGraph,
  type RelationSource,
  type ResolvedLink,
  resolveRelations,
} from "./resolve.js";

const RUNS = { numRuns: 150, endOnFailure: true } as const;

const id = (n: number) => `t${String(n).padStart(7, "0")}`;
const TASKS = [1, 2, 3, 4, 5, 6].map(id);
const NOTES = [11, 12, 13, 14].map((n) => id(n));
const GHOSTS = [91, 92].map(id);
const SOURCE = new Map([
  [
    "platform",
    {
      kind: "tasks",
      subjects: new Map([
        [id(70), { status: "open", display: "?70", title: "there", effective: id(70) }],
        [id(71), { status: "closed", display: "?71", title: "gone", effective: id(70) }],
      ]),
    },
  ],
  ["dark", { kind: "tasks", subjects: null }],
]) satisfies ReadonlyMap<string, RelationSource>;

const pick = (xs: readonly string[]) => fc.constantFrom(...xs);

/** A target as a task's link may write it: any kind, present or not, qualified or not. */
const arbTaskTarget = fc.oneof(
  { weight: 5, arbitrary: pick([...TASKS, ...GHOSTS]) },
  { weight: 3, arbitrary: pick([...NOTES, ...GHOSTS]).map((x) => `notes:${x}`) },
  { weight: 1, arbitrary: pick([...GHOSTS, id(70), id(71)]).map((x) => `platform:${x}`) },
  { weight: 1, arbitrary: pick(GHOSTS).map((x) => `dark:${x}`) },
  { weight: 1, arbitrary: pick(GHOSTS).map((x) => `plan:${x}`) },
  { weight: 1, arbitrary: pick(GHOSTS).map((x) => `elsewhere:${x}`) },
);
const arbRel = fc.constantFrom(...TASK_RELS);
const arbTaskStep: fc.Arbitrary<StepSpec> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc
      .tuple(arbTaskTarget, arbRel, fc.option(fc.constantFrom("1", "2"), { nil: undefined }))
      .map(([to, rel, phase]) => ({
        type: "linked",
        data: { to, rel, ...(phase === undefined ? {} : { phase }) },
      })),
  },
  {
    weight: 3,
    arbitrary: fc
      .tuple(arbTaskTarget, arbRel)
      .map(([to, rel]) => ({ type: "unlinked", data: { to, rel } })),
  },
  {
    weight: 2,
    arbitrary: fc
      .option(pick([...TASKS, ...GHOSTS]), { nil: undefined })
      .map((of) => ({ type: "closed", data: of === undefined ? {} : { of } })),
  },
  { weight: 2, arbitrary: fc.constant({ type: "reopened" }) },
);
const arbTask = (self: string): fc.Arbitrary<SubjectSpec> =>
  fc
    .tuple(
      fc.option(pick([...TASKS, ...GHOSTS]), { nil: undefined }),
      fc.array(arbTaskStep, { maxLength: 8 }),
    )
    .map(([parent, steps]) => ({
      id: self,
      steps: [
        {
          type: "created",
          data: { title: `task ${self}`, ...(parent === undefined ? {} : { parent }) },
        },
        ...steps,
      ],
    }));

const arbNoteTarget = fc.oneof(
  { weight: 3, arbitrary: pick([...NOTES, ...GHOSTS]) },
  { weight: 3, arbitrary: pick([...TASKS, ...GHOSTS]).map((x) => `tasks:${x}`) },
  { weight: 1, arbitrary: pick(GHOSTS).map((x) => `other:${x}`) },
);
const arbNoteStep: fc.Arbitrary<StepSpec> = fc.oneof(
  { weight: 4, arbitrary: arbNoteTarget.map((to) => ({ type: "cited", data: { to } })) },
  { weight: 2, arbitrary: arbNoteTarget.map((by) => ({ type: "retired", data: { by } })) },
  { weight: 2, arbitrary: fc.constant({ type: "revived" }) },
);
const arbNote = (self: string): fc.Arbitrary<SubjectSpec> =>
  fc.array(arbNoteStep, { maxLength: 6 }).map((steps) => ({
    id: self,
    steps: [{ type: "written", data: { title: `note ${self}` } }, ...steps],
  }));

/** The tasks and notes of one repository: a random subset of the ids, each with random steps. */
const arbWorld = fc
  .tuple(fc.subarray(TASKS, { minLength: 1 }), fc.subarray(NOTES))
  .chain(([tasks, notes]) =>
    fc.tuple(fc.tuple(...tasks.map(arbTask)), fc.tuple(...notes.map(arbNote))),
  );

type Rec = { rel: string; to: string; keeps: Record<string, unknown> };

/**
 * What a record's links should be, worked out from the steps alone: a plain list, replayed by the
 * rules the design gives, with the state machine of the example kinds (a `closed` is applied only
 * while open, a `reopened` only while closed).
 */
function expectedTaskLinks(s: SubjectSpec): Rec[] {
  let links: Rec[] = [];
  let open = true;
  const add = (r: Rec) => {
    const at = links.findIndex((l) => l.rel === r.rel && l.to === r.to);
    if (at < 0) links.push(r);
    else links[at] = { ...r };
  };
  for (const step of s.steps) {
    const d = step.data ?? {};
    switch (step.type) {
      case "created":
        if (typeof d.parent === "string") add({ rel: "part-of", to: d.parent, keeps: {} });
        break;
      case "linked":
        add({
          rel: d.rel as string,
          to: d.to as string,
          keeps: d.phase === undefined ? {} : { phase: d.phase },
        });
        break;
      case "unlinked":
        links = links.filter((l) => !(l.rel === d.rel && l.to === d.to));
        break;
      case "closed":
        if (!open) break;
        open = false;
        links = links.filter((l) => l.rel !== "duplicate-of");
        if (typeof d.of === "string") add({ rel: "duplicate-of", to: d.of, keeps: {} });
        break;
      case "reopened":
        if (open) break;
        open = true;
        links = links.filter((l) => l.rel !== "duplicate-of");
        break;
    }
  }
  return links;
}

function expectedNoteLinks(s: SubjectSpec): Rec[] {
  let links: Rec[] = [];
  let live = true;
  for (const step of s.steps) {
    const d = step.data ?? {};
    if (step.type === "cited") {
      if (!links.some((l) => l.rel === "cites" && l.to === d.to)) {
        links.push({ rel: "cites", to: d.to as string, keeps: {} });
      }
    } else if (step.type === "retired" && live) {
      live = false;
      links = links.filter((l) => l.rel !== "replaced-by");
      links.push({ rel: "replaced-by", to: d.by as string, keeps: {} });
    } else if (step.type === "revived" && !live) {
      live = true;
      links = links.filter((l) => l.rel !== "replaced-by");
    }
  }
  return links;
}

/** A link of a record to the record itself. */
const isSelf = (l: ResolvedLink) =>
  l.target.status === "found" &&
  l.target.end.source === null &&
  l.target.end.kind === l.from.kind &&
  l.target.end.id === l.from.id;

const sameLink = (a: Pick<ResolvedLink, "from" | "rel" | "to" | "event">, b: typeof a) =>
  a.from.kind === b.from.kind &&
  a.from.id === b.from.id &&
  a.rel === b.rel &&
  a.to === b.to &&
  a.event === b.event;

interface Built {
  readonly graph: RelationGraph;
  readonly tasks: readonly SubjectSpec[];
  readonly notes: readonly SubjectSpec[];
}

async function build(
  tasks: readonly SubjectSpec[],
  notes: readonly SubjectSpec[],
  order?: (paths: string[]) => string[],
): Promise<Built> {
  const o = order === undefined ? {} : { order };
  const logs = [
    { kind: taskKind as AnyKind, log: await foldEvents(taskKind, specEvents(taskKind, tasks), o) },
    { kind: noteKind as AnyKind, log: await foldEvents(noteKind, specEvents(noteKind, notes), o) },
  ];
  return { graph: resolveRelations({ logs, sources: SOURCE }), tasks, notes };
}

/** Everything the graph says, as plain data, for comparing two graphs. */
function dump(g: RelationGraph, b: Pick<Built, "tasks" | "notes">) {
  const records = [
    ...b.tasks.map((s) => ["tasks", s.id] as const),
    ...b.notes.map((s) => ["notes", s.id] as const),
    ...[...GHOSTS, ...TASKS].map((x) => ["tasks", x] as const),
  ];
  return {
    problems: g.problems,
    records: records.map(([kind, who]) => ({
      kind,
      who,
      end: g.end(kind, who),
      forward: g.forward(kind, who),
      backward: g.backward(kind, who),
    })),
  };
}

describe("links, in both directions", () => {
  it("finds every link that the steps give, and no other, forwards", async () => {
    await fc.assert(
      fc.asyncProperty(arbWorld, async ([tasks, notes]) => {
        const { graph } = await build(tasks, notes);
        for (const s of tasks) {
          expect(
            graph.forward("tasks", s.id).map(({ rel, to, keeps }) => ({ rel, to, keeps })),
          ).toEqual(
            expectedTaskLinks(s).map(({ rel, to, keeps }) => ({
              rel,
              to,
              keeps: keep(rel, to, keeps),
            })),
          );
        }
        for (const s of notes) {
          expect(graph.forward("notes", s.id).map(({ rel, to }) => ({ rel, to }))).toEqual(
            expectedNoteLinks(s).map(({ rel, to }) => ({ rel, to })),
          );
        }
      }),
      RUNS,
    );
  });

  it("finds every link that leads to a record of the repository backwards, and no other", async () => {
    await fc.assert(
      fc.asyncProperty(arbWorld, async ([tasks, notes]) => {
        const { graph } = await build(tasks, notes);
        const all = [
          ...tasks.flatMap((s) => graph.forward("tasks", s.id)),
          ...notes.flatMap((s) => graph.forward("notes", s.id)),
        ];
        const here = (l: ResolvedLink) =>
          l.target.status === "found" && l.target.end.source === null && !isSelf(l);
        const targets = [
          ...TASKS.map((x) => ["tasks", x] as const),
          ...NOTES.map((x) => ["notes", x] as const),
          ...GHOSTS.map((x) => ["tasks", x] as const),
        ];
        let seen = 0;
        for (const [kind, who] of targets) {
          const back = graph.backward(kind, who);
          seen += back.length;
          // Each backward link is a forward link of the record that starts it, aimed at this one.
          for (const l of back) {
            expect(graph.forward(l.from.kind, l.from.id).some((f) => sameLink(f, l))).toBe(true);
            expect(l.target.status === "found" && l.target.end.id === who).toBe(true);
            expect(l.target.status === "found" && l.target.end.kind === kind).toBe(true);
          }
          // Each forward link of the repository that leads here is among them.
          const want = all.filter(
            (l) =>
              here(l) &&
              l.target.status === "found" &&
              l.target.end.kind === kind &&
              l.target.end.id === who,
          );
          expect(back.length).toBe(want.length);
          for (const l of want) expect(back.some((b) => sameLink(b, l))).toBe(true);
        }
        expect(seen).toBe(all.filter(here).length);
      }),
      RUNS,
    );
  });

  it("reports a problem only for a link that is there", async () => {
    await fc.assert(
      fc.asyncProperty(arbWorld, async ([tasks, notes]) => {
        const { graph } = await build(tasks, notes);
        const max = (kind: string, rel: string) =>
          (kind === "tasks" ? taskKind : noteKind).def.relations?.relations[rel]?.max;
        for (const p of graph.problems) {
          const all = graph.forward(p.from.kind, p.from.id).filter((l) => l.rel === p.rel);
          expect(all.length).toBeGreaterThan(0);
          // A link to the record itself counts for nothing but its own problem.
          const links = p.code === "self" ? all : all.filter((l) => !isSelf(l));
          if (p.code === "too-many") {
            expect(links.map((l) => l.to)).toEqual(p.targets);
            expect(p.targets.length).toBeGreaterThan(
              max(p.from.kind, p.rel) ?? Number.POSITIVE_INFINITY,
            );
            expect(p.to).toBe(links[links.length - 1]?.to);
          } else {
            expect(links.some((l) => l.to === p.to && l.event === p.event)).toBe(true);
          }
        }
        // A link to itself has one problem, `self`, and no other; any other link has no `self`.
        for (const s of [
          ...tasks.map((t) => ["tasks", t.id]),
          ...notes.map((n) => ["notes", n.id]),
        ]) {
          for (const l of graph.forward(s[0] as string, s[1] as string)) {
            const own = graph.problems.filter(
              (p) =>
                p.from.id === l.from.id &&
                p.from.kind === l.from.kind &&
                p.rel === l.rel &&
                p.to === l.to &&
                p.event === l.event &&
                p.code !== "too-many",
            );
            expect(own.some((p) => p.code === "self")).toBe(isSelf(l));
            if (isSelf(l)) expect(own.map((p) => p.code)).toEqual(["self"]);
          }
        }
        // And the reverse: a record over its limit is reported once.
        for (const s of tasks) {
          const parents = graph
            .forward("tasks", s.id)
            .filter((l) => l.rel === "part-of" && !isSelf(l));
          const reported = graph.problems.filter(
            (p) => p.code === "too-many" && p.from.id === s.id && p.rel === "part-of",
          );
          expect(reported.length).toBe(parents.length > 1 ? 1 : 0);
        }
      }),
      RUNS,
    );
  });

  it("gives the same result for every order of the files", async () => {
    await fc.assert(
      fc.asyncProperty(arbWorld, fc.gen(), async ([tasks, notes], g) => {
        const base = await build(tasks, notes);
        const shuffled = await build(tasks, notes, (paths) =>
          g(fc.shuffledSubarray, paths, { minLength: paths.length, maxLength: paths.length }),
        );
        expect(dump(shuffled.graph, shuffled)).toEqual(dump(base.graph, base));
      }),
      RUNS,
    );
  });

  it("gives the same result when asked twice, and for logs listed the other way round", async () => {
    await fc.assert(
      fc.asyncProperty(arbWorld, async ([tasks, notes]) => {
        const { graph } = await build(tasks, notes);
        const logs = [
          {
            kind: noteKind as AnyKind,
            log: await foldEvents(noteKind, specEvents(noteKind, notes)),
          },
          {
            kind: taskKind as AnyKind,
            log: await foldEvents(taskKind, specEvents(taskKind, tasks)),
          },
        ];
        const flipped = resolveRelations({ logs, sources: SOURCE });
        expect(dump(flipped, { tasks, notes })).toEqual(dump(graph, { tasks, notes }));
      }),
      RUNS,
    );
  });
});

/** What a link keeps: `phase`, and only for a target of the kind that keeps it. */
function keep(rel: string, to: string, keeps: Record<string, unknown>): Record<string, unknown> {
  return rel === "implements" && to.startsWith("plan:") ? keeps : {};
}
