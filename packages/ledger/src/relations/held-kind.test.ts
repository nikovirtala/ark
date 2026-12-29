import { describe, expect, it } from "vitest";
import { taskKind } from "../testing/relation-kinds.js";
import { foldSpecs } from "../testing/relation-logs.js";
import { type RelationSource, resolveRelations } from "./resolve.js";

const id = (n: number) => `t${String(n).padStart(7, "0")}`;
const [A, N1, N2] = [id(1), id(11), id(12)];

// `implements` in the test kinds names the `notes` kind, which these repositories don't have.
async function target(sources: ReadonlyMap<string, RelationSource> | null) {
  const log = await foldSpecs(taskKind, [
    {
      id: A,
      steps: [
        { type: "created", data: { title: "a" } },
        { type: "linked", data: { to: `notes:${N1}`, rel: "implements" } },
        { type: "linked", data: { to: `notes:${N2}`, rel: "implements" } },
      ],
    },
  ]);
  const g = resolveRelations({ logs: [{ kind: taskKind, log }], sources });
  return { g, targets: g.forward("tasks", A).map((l) => l.target) };
}

describe("a kind that the repository doesn't have, and a source of its name", () => {
  const held = new Map([
    [
      "notes",
      {
        kind: "notes",
        subjects: new Map([[N1, { status: "open", display: "n1", title: "One", effective: N1 }]]),
      },
    ],
  ]);

  it("is not here without such a source, or when sources aren't read", async () => {
    for (const sources of [new Map(), null]) {
      const { targets, g } = await target(sources);
      expect(targets.map((t) => t.status)).toEqual(["not-here", "not-here"]);
      expect(g.problems).toEqual([]);
    }
  });

  it("is read from the source of its name: found, or missing in it", async () => {
    const { targets, g } = await target(held);
    expect(targets[0]).toMatchObject({
      status: "found",
      end: { kind: "notes", source: "notes", id: N1, state: "open", title: "One" },
    });
    expect(targets[1]).toMatchObject({ status: "missing", kind: "notes", id: N2 });
    expect(g.problems.map((p) => p.code)).toEqual(["missing-target"]);
  });

  it("is unread when the source of its name isn't read", async () => {
    const { targets } = await target(new Map([["notes", { kind: "notes", subjects: null }]]));
    expect(targets.map((t) => t.status)).toEqual(["unread", "unread"]);
  });
});
