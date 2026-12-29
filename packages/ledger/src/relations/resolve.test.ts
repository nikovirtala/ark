import { describe, expect, it } from "vitest";
import { KindDefinitionError } from "../errors.js";
import { defineKind, eventType } from "../kind/define.js";
import { declareRelations } from "../kind/relations.js";
import type { AnyKind } from "../kind/types.js";
import { noteKind, tagKind, taskKind } from "../testing/relation-kinds.js";
import { foldSpecs, type SubjectSpec } from "../testing/relation-logs.js";
import { type RelationSource, resolveRelations } from "./resolve.js";

// Ids that read as subject ids (`[0-9a-hjkmnp-tv-z]{8}`).
const id = (n: number) => `t${String(n).padStart(7, "0")}`;
const [A, B, C, D, E] = [id(1), id(2), id(3), id(4), id(5)];
const [N1, N2, N3] = [id(11), id(12), id(13)];

const task = (who: string, ...steps: SubjectSpec["steps"][number][]): SubjectSpec => ({
  id: who,
  steps: [{ type: "created", data: { title: `task ${who}` } }, ...steps],
});
const note = (who: string, ...steps: SubjectSpec["steps"][number][]): SubjectSpec => ({
  id: who,
  steps: [{ type: "written", data: { title: `note ${who}` } }, ...steps],
});
const link = (to: string, rel: string, extra: Record<string, unknown> = {}) => ({
  type: "linked",
  data: { to, rel, ...extra },
});
const unlink = (to: string, rel: string) => ({ type: "unlinked", data: { to, rel } });

async function graphOf(
  tasks: readonly SubjectSpec[],
  notes: readonly SubjectSpec[] = [],
  sources: ReadonlyMap<string, RelationSource> | null = new Map(),
) {
  return resolveRelations({
    logs: [
      { kind: taskKind, log: await foldSpecs(taskKind, tasks) },
      ...(notes.length === 0 ? [] : [{ kind: noteKind, log: await foldSpecs(noteKind, notes) }]),
    ],
    sources,
  });
}

describe("links of a record", () => {
  it("follows a link forwards and back, with what the other end is", async () => {
    const g = await graphOf([task(A, link(B, "depends-on")), task(B, { type: "closed" })]);
    expect(g.forward("tasks", A)).toMatchObject([
      {
        from: { kind: "tasks", id: A },
        rel: "depends-on",
        to: B,
        target: {
          status: "found",
          end: {
            kind: "tasks",
            source: null,
            id: B,
            display: B,
            title: `task ${B}`,
            state: "closed",
            resolution: "done",
            standIn: null,
          },
        },
      },
    ]);
    expect(g.backward("tasks", B).map((l) => [l.from.id, l.rel])).toEqual([[A, "depends-on"]]);
    expect(g.backward("tasks", A)).toEqual([]);
    expect(g.problems).toEqual([]);
  });

  it("reads the parent of the first event and links of the other event types alike", async () => {
    const g = await graphOf([
      task(A),
      {
        id: B,
        steps: [{ type: "created", data: { title: "b", parent: A } }, link(C, "depends-on")],
      },
      task(C),
    ]);
    expect(g.forward("tasks", B).map((l) => [l.rel, l.to, l.event.length])).toEqual([
      ["part-of", A, 26],
      ["depends-on", C, 26],
    ]);
    expect(g.backward("tasks", A).map((l) => l.from.id)).toEqual([B]);
  });

  it("follows links across kinds in both directions", async () => {
    const g = await graphOf(
      [task(A, link(`notes:${N1}`, "implements"), link(`notes:${N2}`, "depends-on"))],
      [note(N1), note(N2, { type: "cited", data: { to: `tasks:${A}` } })],
    );
    expect(g.forward("tasks", A).map((l) => [l.rel, l.target.status])).toEqual([
      ["implements", "found"],
      ["depends-on", "found"],
    ]);
    expect(g.backward("notes", N1).map((l) => [l.from.kind, l.from.id, l.rel])).toEqual([
      ["tasks", A, "implements"],
    ]);
    expect(g.backward("tasks", A).map((l) => [l.from.kind, l.from.id, l.rel])).toEqual([
      ["notes", N2, "cites"],
    ]);
    expect(g.problems).toEqual([]);
  });

  it("shows the record of an unlinked and relinked link as one link, made current again", async () => {
    const g = await graphOf([
      task(A, link(B, "depends-on"), link(C, "depends-on"), unlink(B, "depends-on")),
      task(B),
      task(C),
    ]);
    expect(g.forward("tasks", A).map((l) => l.to)).toEqual([C]);
    expect(g.backward("tasks", B)).toEqual([]);
    const again = await graphOf([
      task(
        A,
        link(B, "depends-on"),
        link(C, "depends-on"),
        unlink(B, "depends-on"),
        link(B, "depends-on"),
        link(C, "depends-on"),
      ),
      task(B),
      task(C),
    ]);
    // C stayed current, so it keeps its place; B is current since the second link.
    expect(again.forward("tasks", A).map((l) => l.to)).toEqual([C, B]);
    const first = again.forward("tasks", A).find((l) => l.to === C);
    const plain = await graphOf([
      task(A, link(B, "depends-on"), link(C, "depends-on"), unlink(B, "depends-on")),
      task(B),
      task(C),
    ]);
    expect(first?.event).toBe(plain.forward("tasks", A)[0]?.event);
    expect(again.backward("tasks", B).map((l) => l.from.id)).toEqual([A]);
  });

  it("ends a link that an unlink names, whatever its relation, only for that relation", async () => {
    const g = await graphOf([
      task(A, link(B, "depends-on"), link(B, "part-of"), unlink(B, "depends-on")),
      task(B),
    ]);
    expect(g.forward("tasks", A).map((l) => l.rel)).toEqual(["part-of"]);
  });

  it("keeps what a link keeps for the target's kind, and the later statement wins", async () => {
    const plan = `plan:${id(21)}`;
    const g = await graphOf(
      [
        task(
          A,
          link(plan, "implements", { phase: "1" }),
          link(plan, "implements", { phase: "2" }),
          link(`notes:${N1}`, "implements", { phase: "9" }),
        ),
      ],
      [note(N1)],
    );
    const [onPlan, onNote] = g.forward("tasks", A);
    expect(onPlan).toMatchObject({ keeps: { phase: "2" }, ignored: [] });
    expect(onNote).toMatchObject({ keeps: {}, ignored: ["phase"] });
    expect(g.forward("tasks", A)).toHaveLength(2);
  });

  it("returns the same records for a kind without declared relations", async () => {
    const { relations: _, ...def } = taskKind.def;
    const plain = { ...taskKind, def } as AnyKind;
    const g = resolveRelations({
      logs: [{ kind: plain, log: await foldSpecs(taskKind, [task(A, link(B, "depends-on"))]) }],
    });
    expect(g.forward("tasks", A)).toEqual([]);
    expect(g.end("tasks", A)).toMatchObject({ id: A, title: null, state: "open" });
  });

  it("refuses two logs of one kind", async () => {
    const log = await foldSpecs(taskKind, [task(A)]);
    expect(() =>
      resolveRelations({
        logs: [
          { kind: taskKind, log },
          { kind: taskKind, log },
        ],
      }),
    ).toThrow(/two logs of kind "tasks"/);
  });
});

describe("what is wrong with a link", () => {
  it("reports a target that isn't in the log, and one without a valid first event", async () => {
    const stray: SubjectSpec = { id: C, steps: [{ type: "closed" }] };
    const g = await graphOf([task(A, link(B, "depends-on"), link(C, "depends-on")), stray]);
    expect(g.forward("tasks", A).map((l) => l.target.status)).toEqual(["missing", "unfolded"]);
    expect(g.problems).toMatchObject([
      {
        code: "missing-target",
        from: { kind: "tasks", id: A },
        rel: "depends-on",
        to: B,
        source: null,
      },
      { code: "unfolded-target", from: { kind: "tasks", id: A }, rel: "depends-on", to: C },
    ]);
  });

  it("reports a target of a kind the relation doesn't allow, before looking for it", async () => {
    const g = await graphOf(
      [
        task(A, link(N1, "implements")),
        task(B, link(`notes:${N1}`, "part-of")),
        task(C, link(`notes:${id(30)}`, "part-of")),
      ],
      [note(N1)],
    );
    expect(g.problems).toMatchObject([
      {
        code: "wrong-kind",
        rel: "implements",
        to: N1,
        expected: ["notes", "plan"],
        actual: "tasks",
      },
      {
        code: "wrong-kind",
        rel: "part-of",
        to: `notes:${N1}`,
        expected: ["tasks"],
        actual: "notes",
      },
      { code: "wrong-kind", rel: "part-of", expected: ["tasks"], actual: "notes" },
    ]);
  });

  it("reports one link too many, with every target, on the latest event", async () => {
    const g = await graphOf([
      task(A, link(B, "part-of"), link(C, "part-of"), link(D, "part-of")),
      task(B),
      task(C),
      task(D),
    ]);
    const [problem, ...rest] = g.problems;
    expect(rest).toEqual([]);
    expect(problem).toMatchObject({
      code: "too-many",
      from: { kind: "tasks", id: A },
      rel: "part-of",
      to: D,
      max: 1,
      targets: [B, C, D],
    });
    expect(problem?.event).toBe(g.forward("tasks", A)[2]?.event);
  });

  it("counts a parent from `created` and one from `linked` together", async () => {
    const g = await graphOf([
      { id: A, steps: [{ type: "created", data: { title: "a", parent: B } }, link(C, "part-of")] },
      task(B),
      task(C),
    ]);
    expect(g.problems).toMatchObject([{ code: "too-many", targets: [B, C] }]);
  });

  it("reports no excess once an unlink brings the count back", async () => {
    const g = await graphOf([
      task(A, link(B, "part-of"), link(C, "part-of"), unlink(B, "part-of")),
      task(B),
      task(C),
    ]);
    expect(g.problems).toEqual([]);
  });
});

describe("a target in a source", () => {
  const issueSource = (
    subjects: RelationSource["subjects"],
    kind = "tasks",
  ): ReadonlyMap<string, RelationSource> => new Map([["platform", { kind, subjects }]]);
  const there = new Map([
    [
      B,
      { status: "open", display: "?7", title: "Provide the API", effective: B, resolution: null },
    ],
    [C, { status: "closed", display: "?8", title: "Old", effective: D, resolution: "duplicate" }],
  ]);

  it("finds a record that is read, with its stand-in as the source followed it", async () => {
    const g = await graphOf(
      [task(A, link(`platform:${B}`, "depends-on"), link(`platform:${C}`, "depends-on"))],
      [],
      issueSource(there),
    );
    expect(g.forward("tasks", A)).toMatchObject([
      {
        target: {
          status: "found",
          end: {
            kind: "tasks",
            source: "platform",
            id: B,
            display: "?7",
            state: "open",
            standIn: null,
          },
        },
      },
      {
        target: {
          status: "found",
          end: {
            id: C,
            state: "closed",
            resolution: "duplicate",
            standIn: { chain: [D], ended: "elsewhere" },
          },
        },
      },
    ]);
    expect(g.problems).toEqual([]);
    // Links into a source can't be followed back.
    expect(g.backward("tasks", B)).toEqual([]);
  });

  it("reports an id the read source doesn't hold", async () => {
    const g = await graphOf([task(A, link(`platform:${D}`, "depends-on"))], [], issueSource(there));
    expect(g.problems).toMatchObject([
      { code: "missing-target", source: "platform", to: `platform:${D}` },
    ]);
  });

  it("doesn't check a source that isn't read, and says so", async () => {
    const g = await graphOf([task(A, link(`platform:${D}`, "depends-on"))], [], issueSource(null));
    expect(g.forward("tasks", A)[0]?.target).toEqual({
      status: "unread",
      kind: "tasks",
      source: "platform",
      id: D,
    });
    expect(g.problems).toMatchObject([{ code: "unread-source", source: "platform" }]);
  });

  it("reports a source of the wrong kind, found or not", async () => {
    const g = await graphOf(
      [task(A, link(`platform:${B}`, "depends-on"), link(`platform:${B}`, "part-of"))],
      [],
      issueSource(there, "notes"),
    );
    expect(g.problems).toMatchObject([
      { code: "wrong-kind", rel: "part-of", actual: "notes", expected: ["tasks"] },
    ]);
  });

  it("reports a prefix that is no source and no kind", async () => {
    const g = await graphOf(
      [task(A, link(`elsewhere:${B}`, "depends-on"))],
      [],
      issueSource(there),
    );
    expect(g.forward("tasks", A).map((l) => l.target.status)).toEqual(["unknown-source"]);
    expect(g.problems).toMatchObject([{ code: "unknown-source", source: "elsewhere" }]);
  });

  it("leaves a prefix unchecked when no source is read", async () => {
    const g = await graphOf([task(A, link(`elsewhere:${B}`, "depends-on"))], [], null);
    expect(g.forward("tasks", A)[0]?.target).toMatchObject({ status: "unread", kind: null });
    expect(g.problems).toMatchObject([{ code: "unread-source", source: "elsewhere" }]);
  });
});

describe("a target of a kind that isn't registered", () => {
  it("says the target isn't here when a relation names its kind, and reports no problem", async () => {
    const g = await graphOf([task(A, link(`plan:${B}`, "implements", { phase: "1" }))]);
    expect(g.forward("tasks", A)).toMatchObject([
      { keeps: { phase: "1" }, target: { status: "not-here", kind: "plan", id: B } },
    ]);
    expect(g.problems).toEqual([]);
  });

  it("is a wrong kind where the relation doesn't name it", async () => {
    const g = await graphOf([task(A, link(`plan:${B}`, "depends-on"))]);
    expect(g.forward("tasks", A)[0]?.target.status).toBe("not-here");
    expect(g.problems).toMatchObject([{ code: "wrong-kind", actual: "plan" }]);
  });

  it("finds the target once the kind is registered", async () => {
    const g = await graphOf([task(A, link(`notes:${N1}`, "implements"))], [note(N1)]);
    expect(g.forward("tasks", A)[0]?.target.status).toBe("found");
    const without = await graphOf([task(A, link(`notes:${N1}`, "implements"))]);
    expect(without.forward("tasks", A)[0]?.target.status).toBe("not-here");
  });
});

describe("the record that stands in", () => {
  const dup = (of: string) => ({ type: "closed", data: { of } });

  it("follows a chain to its end, through records that stand in for each other", async () => {
    const g = await graphOf([task(A, dup(B)), task(B, dup(C)), task(C, dup(D)), task(D)]);
    expect(g.end("tasks", A)?.standIn).toEqual({
      chain: [B, C, D],
      ended: "record",
      cycleAt: null,
    });
    expect(g.end("tasks", C)?.standIn).toEqual({ chain: [D], ended: "record", cycleAt: null });
    expect(g.end("tasks", D)?.standIn).toBeNull();
  });

  it("shows the stand-in in the end of a link", async () => {
    const g = await graphOf([task(A, link(B, "depends-on")), task(B, dup(C)), task(C)]);
    expect(g.forward("tasks", A)[0]).toMatchObject({
      target: { end: { id: B, resolution: "duplicate", standIn: { chain: [C], ended: "record" } } },
    });
  });

  it("ends a cycle with a result that says so", async () => {
    const g = await graphOf([task(A, dup(B)), task(B, dup(C)), task(C, dup(A))]);
    expect(g.end("tasks", A)?.standIn).toEqual({ chain: [B, C], ended: "cycle", cycleAt: A });
    expect(g.end("tasks", B)?.standIn).toEqual({ chain: [C, A], ended: "cycle", cycleAt: B });
  });

  it("ends a cycle that the start isn't on", async () => {
    const g = await graphOf([task(A, dup(B)), task(B, dup(C)), task(C, dup(B))]);
    expect(g.end("tasks", A)?.standIn).toEqual({ chain: [B, C], ended: "cycle", cycleAt: B });
  });

  it("ends a record that stands in for itself", async () => {
    const g = await graphOf([task(A, dup(A))]);
    expect(g.end("tasks", A)?.standIn).toEqual({ chain: [], ended: "cycle", cycleAt: A });
  });

  it("ends a chain at a record that isn't in the log", async () => {
    const g = await graphOf([task(A, dup(B)), task(B, dup(C))]);
    expect(g.end("tasks", A)?.standIn).toEqual({ chain: [B, C], ended: "missing", cycleAt: null });
  });

  it("ends a chain at another log", async () => {
    const g = await graphOf(
      [],
      [note(N1, { type: "retired", data: { by: `other:${N2}` } })],
      new Map(),
    );
    expect(g.end("notes", N1)?.standIn).toEqual({
      chain: [`other:${N2}`],
      ended: "elsewhere",
      cycleAt: null,
    });
  });

  it("stops standing in once the record is reopened or revived", async () => {
    const g = await graphOf(
      [task(A, dup(B), { type: "reopened" }), task(B)],
      [note(N1, { type: "retired", data: { by: N2 } }, { type: "revived" }), note(N2)],
    );
    expect(g.end("tasks", A)?.standIn).toBeNull();
    expect(g.end("notes", N1)?.standIn).toBeNull();
    expect(g.forward("tasks", A)).toEqual([]);
  });

  it("replaces the stand-in when the record is closed again", async () => {
    const g = await graphOf([task(A, dup(B), { type: "reopened" }, dup(C)), task(B), task(C)]);
    expect(g.forward("tasks", A).map((l) => l.to)).toEqual([C]);
    expect(g.end("tasks", A)?.standIn?.chain).toEqual([C]);
  });
});

describe("order", () => {
  it("lists links by kind, record and the order they became current", async () => {
    const g = await graphOf(
      [
        task(B, link(A, "depends-on")),
        task(A),
        task(C, link(A, "depends-on"), link(A, "part-of")),
        task(D),
        task(E),
      ],
      [note(N1, { type: "cited", data: { to: `tasks:${A}` } })],
    );
    expect(g.backward("tasks", A).map((l) => [l.from.kind, l.from.id, l.rel])).toEqual([
      ["notes", N1, "cites"],
      ["tasks", B, "depends-on"],
      ["tasks", C, "depends-on"],
      ["tasks", C, "part-of"],
    ]);
  });

  it("numbers displays only for records with the numbered event", async () => {
    const log = await foldSpecs(taskKind, [task(A), task(B)]);
    const g = resolveRelations({
      logs: [
        {
          kind: taskKind,
          log,
          numbering: {
            available: true,
            reason: null,
            ref: null,
            commit: null,
            byId: new Map([[A, 7]]),
            byNumber: new Map([[7, A]]),
          },
        },
      ],
    });
    expect(g.end("tasks", A)?.display).toBe("T-7");
    expect(g.end("tasks", B)?.display).toBe(B);
    expect(g.end("tasks", N3)).toBeNull();
  });
});

describe("a link to the record itself", () => {
  it("is a problem of its own, and counts for nothing else", async () => {
    const g = await graphOf([
      task(A, link(A, "part-of"), link(B, "part-of"), link(A, "implements"), link(A, "depends-on")),
      task(B),
    ]);
    expect(g.problems).toMatchObject([
      { code: "self", from: { id: A }, rel: "part-of", to: A },
      { code: "self", from: { id: A }, rel: "implements", to: A },
      { code: "self", from: { id: A }, rel: "depends-on", to: A },
    ]);
    // Not too many (one parent besides itself), not a wrong kind for `implements`.
    expect(g.forward("tasks", A).map((l) => l.target.status)).toEqual([
      "found",
      "found",
      "found",
      "found",
    ]);
    expect(g.backward("tasks", A)).toEqual([]);
    expect(g.backward("tasks", B).map((l) => l.from.id)).toEqual([A]);
  });

  it("is a self link when the prefix names the record's own kind, too", async () => {
    const g = await graphOf([task(A, link(`tasks:${A}`, "depends-on"))]);
    expect(g.problems).toMatchObject([{ code: "self", to: `tasks:${A}` }]);
  });

  it("doesn't make a link to another record of the same kind a self link", async () => {
    const g = await graphOf([task(A, link(B, "depends-on")), task(B)]);
    expect(g.problems).toEqual([]);
  });
});

describe("a missing target in a log of the repository", () => {
  it("has no source, and names the kind that the prefix is", async () => {
    const g = await graphOf([task(A, link(`notes:${N2}`, "implements"))], [note(N1)]);
    expect(g.forward("tasks", A)[0]?.target).toEqual({
      status: "missing",
      kind: "notes",
      source: null,
      id: N2,
    });
    expect(g.problems).toMatchObject([{ code: "missing-target", source: null }]);
  });
});

describe("names that an object has", () => {
  it("are kinds and sources like any other", async () => {
    const there = new Map([[B, { status: "open", display: B, title: "b", effective: B }]]);
    const g = await graphOf(
      [task(A, link(`constructor:${B}`, "implements", { phase: "1" }))],
      [],
      new Map([["constructor", { kind: "constructor", subjects: there }]]),
    );
    expect(g.forward("tasks", A)).toMatchObject([
      { keeps: {}, ignored: ["phase"], target: { status: "found", end: { kind: "constructor" } } },
    ]);
    expect(g.problems.map((p) => p.code)).toEqual(["wrong-kind"]);
  });
});

describe("what a link states", () => {
  it("lists the fields the relation doesn't keep, sorted", async () => {
    const g = await graphOf(
      [
        task(
          A,
          link(`notes:${N1}`, "implements", { weight: "3", phase: "1", label: "x" }),
          link(`plan:${id(21)}`, "implements", { weight: "3", phase: "1", label: "x" }),
        ),
      ],
      [note(N1)],
    );
    const [onNote, onPlan] = g.forward("tasks", A);
    expect(onNote).toMatchObject({ keeps: {}, ignored: ["label", "phase", "weight"] });
    expect(onPlan).toMatchObject({ keeps: { phase: "1" }, ignored: ["label", "weight"] });
  });
});

describe("a kind that only receives links", () => {
  it("is described, linked to and followed back like any other", async () => {
    const tag = (who: string, name: string): SubjectSpec => ({
      id: who,
      steps: [{ type: "made", data: { name } }],
    });
    const g = resolveRelations({
      logs: [
        {
          kind: taskKind,
          log: await foldSpecs(taskKind, [task(A, link(`tags:${B}`, "depends-on"))]),
        },
        { kind: tagKind, log: await foldSpecs(tagKind, [tag(B, "urgent")]) },
      ],
    });
    expect(g.forward("tasks", A)[0]?.target).toMatchObject({
      status: "found",
      end: { kind: "tags", id: B, title: "urgent", state: "on", resolution: null, standIn: null },
    });
    expect(g.backward("tags", B).map((l) => [l.from.id, l.rel])).toEqual([[A, "depends-on"]]);
    expect(g.forward("tags", B)).toEqual([]);
    expect(g.problems).toEqual([]);
  });
});

describe("the stand-in of a source's record", () => {
  const source = (effective: string | null): ReadonlyMap<string, RelationSource> =>
    new Map([
      [
        "platform",
        {
          kind: "tasks",
          subjects: new Map([[B, { status: "closed", display: B, title: "b", effective }]]),
        },
      ],
    ]);

  it("ends as a cycle when the source has no record in force", async () => {
    const g = await graphOf([task(A, link(`platform:${B}`, "depends-on"))], [], source(null));
    expect(g.forward("tasks", A)[0]?.target).toMatchObject({
      end: { standIn: { chain: [], ended: "cycle", cycleAt: null } },
    });
  });

  it("is none when the record is in force itself", async () => {
    const g = await graphOf([task(A, link(`platform:${B}`, "depends-on"))], [], source(B));
    expect(g.forward("tasks", A)[0]?.target).toMatchObject({ end: { standIn: null } });
  });
});

describe("display", () => {
  it("is the number only for a record that has the numbered event", async () => {
    const log = await foldSpecs(noteKind, [
      note(N1, { type: "cited", data: { to: `tasks:${A}` } }),
      note(N2),
    ]);
    const numbering = {
      available: true,
      reason: null,
      ref: null,
      commit: null,
      byId: new Map([
        [N1, 3],
        [N2, 4],
      ]),
      byNumber: new Map([
        [3, N1],
        [4, N2],
      ]),
    };
    const g = resolveRelations({ logs: [{ kind: noteKind, log, numbering }] });
    expect(g.end("notes", N1)?.display).toBe("N-3");
    expect(g.end("notes", N2)?.display).toBe(N2);
  });
});

describe("the later of two stand-ins", () => {
  const events = {
    made: eventType()({ data: { type: "object" }, allowedIn: [], to: "on" }),
    tied: eventType<{ to: string }>()({
      data: { type: "object", required: ["to"], properties: { to: { type: "string" } } },
      allowedIn: "any",
      to: null,
    }),
  } as const;
  const pairKind = defineKind({
    name: "pair",
    schema: "pair/v1",
    states: ["on"],
    events,
    initial: "made",
    reduce: (state: null | object) => state ?? {},
    project: (s) => s.id,
    body: "none",
    layout: { bodies: null, events: "events" },
    defaultRoot: "log/pairs",
    sourceName: "pairs",
    options: undefined,
    relations: declareRelations<typeof events>()({
      relations: { "stands-for": { to: ["pairs"], max: 1 } },
      events: { tied: { carries: ["stands-for"], add: (d) => [{ rel: "stands-for", to: d.to }] } },
      standIn: "stands-for",
      describe: () => ({ title: "", resolution: null }),
    }),
  });
  const pair = (who: string, ...to: string[]): SubjectSpec => ({
    id: who,
    steps: [{ type: "made" }, ...to.map((t) => ({ type: "tied", data: { to: t } }))],
  });

  it("is the one that stands in, as a replaced record holds its latest replacement", async () => {
    const g = resolveRelations({
      logs: [{ kind: pairKind, log: await foldSpecs(pairKind, [pair(A, B, C), pair(B), pair(C)]) }],
    });
    expect(g.end("pairs", A)?.standIn).toEqual({ chain: [C], ended: "record", cycleAt: null });
    expect(g.problems).toMatchObject([{ code: "too-many", targets: [B, C] }]);
  });
});

describe("a read that names a relation its event doesn't carry", () => {
  const events = {
    made: eventType()({ data: { type: "object" }, allowedIn: [], to: "on" }),
    tied: eventType<{ to: string }>()({
      data: { type: "object", required: ["to"], properties: { to: { type: "string" } } },
      allowedIn: "any",
      to: null,
    }),
  } as const;
  const kindWith = (tied: object) =>
    defineKind({
      name: "odd",
      schema: "odd/v1",
      states: ["on"],
      events,
      initial: "made",
      reduce: (state: null | object) => state ?? {},
      project: (s) => s.id,
      body: "none",
      layout: { bodies: null, events: "events" },
      defaultRoot: "log/odd",
      sourceName: "odds",
      options: undefined,
      relations: declareRelations<typeof events>()({
        relations: { one: { to: ["odds"] }, two: { to: ["odds"] } },
        events: { tied: tied as never },
        describe: () => ({ title: "", resolution: null }),
      }),
    });
  const spec: SubjectSpec = { id: A, steps: [{ type: "made" }, { type: "tied", data: { to: B } }] };

  it("is an error when it happens, for an add and for a remove", async () => {
    for (const tied of [
      { carries: ["one", "two"], add: (d: { to: string }) => [{ rel: "three", to: d.to }] },
      { carries: ["one", "two"], remove: (d: { to: string }) => [{ rel: "three", to: d.to }] },
    ]) {
      const kind = kindWith(tied);
      const run = async () =>
        resolveRelations({ logs: [{ kind, log: await foldSpecs(kind, [spec]) }] });
      await expect(run()).rejects.toThrow(KindDefinitionError);
      await expect(run()).rejects.toThrow(/event type "tied" give relation "three"/);
    }
  });

  it("is fine for a relation the event carries", async () => {
    const kind = kindWith({
      carries: ["one", "two"],
      add: (d: { to: string }) => [{ rel: "two", to: d.to }],
    });
    const g = resolveRelations({
      logs: [{ kind, log: await foldSpecs(kind, [spec, { id: B, steps: [{ type: "made" }] }]) }],
    });
    expect(g.forward("odds", A).map((l) => l.rel)).toEqual(["two"]);
  });
});

describe("a relation with a limit above one", () => {
  const events = {
    made: eventType()({ data: { type: "object" }, allowedIn: [], to: "on" }),
    tied: eventType<{ to: string }>()({
      data: { type: "object", required: ["to"], properties: { to: { type: "string" } } },
      allowedIn: "any",
      to: null,
    }),
  } as const;
  const cappedKind = defineKind({
    name: "capped",
    schema: "capped/v1",
    states: ["on"],
    events,
    initial: "made",
    reduce: (state: null | object) => state ?? {},
    project: (s) => s.id,
    body: "none",
    layout: { bodies: null, events: "events" },
    defaultRoot: "log/capped",
    sourceName: "cappeds",
    options: undefined,
    relations: declareRelations<typeof events>()({
      relations: { tied: { to: ["cappeds"], max: 2 } },
      events: { tied: { carries: ["tied"], add: (d) => [{ rel: "tied", to: d.to }] } },
      describe: () => ({ title: "", resolution: null }),
    }),
  });
  const capped = (who: string, ...to: string[]): SubjectSpec => ({
    id: who,
    steps: [{ type: "made" }, ...to.map((t) => ({ type: "tied", data: { to: t } }))],
  });
  const problemsOf = async (...to: string[]) =>
    resolveRelations({
      logs: [
        {
          kind: cappedKind,
          log: await foldSpecs(cappedKind, [capped(A, ...to), capped(B), capped(C), capped(D)]),
        },
      ],
    }).problems;

  it("allows as many links as the limit", async () => {
    expect(await problemsOf(B)).toEqual([]);
    expect(await problemsOf(B, C)).toEqual([]);
  });

  it("reports the link over the limit, with every target and the limit", async () => {
    expect(await problemsOf(B, C, D)).toMatchObject([
      { code: "too-many", from: { id: A }, rel: "tied", to: D, max: 2, targets: [B, C, D] },
    ]);
  });
});

describe("a record of a source that is a fork of the log", () => {
  it("is not the record that links to it, though its kind and id are the same", async () => {
    const fork: ReadonlyMap<string, RelationSource> = new Map([
      [
        "fork",
        {
          kind: "tasks",
          subjects: new Map([[A, { status: "open", display: A, title: "a", effective: A }]]),
        },
      ],
    ]);
    const g = await graphOf(
      [task(A, link(`fork:${A}`, "depends-on"), link(`fork:${A}`, "part-of"))],
      [],
      fork,
    );
    expect(g.problems).toEqual([]);
    expect(g.forward("tasks", A).map((l) => l.target.status)).toEqual(["found", "found"]);
    expect(g.forward("tasks", A)[0]?.target).toMatchObject({ end: { source: "fork", id: A } });
  });
});

describe("a prefix that names a kind of the repository", () => {
  // The same kind, saying nothing about its name being a prefix: a source may take the name.
  const { relations: decl, ...def } = taskKind.def;
  const quiet = { ...taskKind, def: { ...def, relations: { ...decl, prefix: false } } } as AnyKind;
  const there = new Map([[B, { status: "open", display: B, title: "b", effective: B }]]);
  const read = async (to: string, sources: ReadonlyMap<string, RelationSource> | null) =>
    resolveRelations({
      logs: [
        { kind: quiet, log: await foldSpecs(taskKind, [task(A, link(to, "depends-on")), task(B)]) },
        { kind: noteKind, log: await foldSpecs(noteKind, [note(N1)]) },
      ],
      sources,
    });

  it("is read among the sources when the kind doesn't say its name is a prefix", async () => {
    const g = await read(`tasks:${B}`, new Map([["tasks", { kind: "tasks", subjects: there }]]));
    expect(g.forward("tasks", A)[0]?.target).toMatchObject({
      status: "found",
      end: { source: "tasks", id: B },
    });
    expect(g.backward("tasks", B)).toEqual([]);
    expect(g.problems).toEqual([]);
  });

  it("is an unknown source when there is none", async () => {
    const g = await read(`tasks:${B}`, new Map());
    expect(g.forward("tasks", A)[0]?.target).toEqual({
      status: "unknown-source",
      source: "tasks",
      id: B,
    });
    expect(g.problems).toMatchObject([{ code: "unknown-source", source: "tasks" }]);
  });

  it("is the repository's own log when the kind says so", async () => {
    const g = await read(`notes:${N1}`, new Map());
    expect(g.forward("tasks", A)[0]?.target).toMatchObject({
      status: "found",
      end: { source: null, kind: "notes" },
    });
  });

  it("is still not here for a kind a relation names and nothing has", async () => {
    const g = await read(`plan:${B}`, new Map());
    expect(g.forward("tasks", A)[0]?.target.status).toBe("not-here");
  });
});
