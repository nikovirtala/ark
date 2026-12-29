import { describe, expect, it } from "vitest";
import { taskKind } from "../testing/relation-kinds.js";
import { foldSpecs, type SubjectSpec } from "../testing/relation-logs.js";
import { type ForeignRecord, resolveRelations } from "./resolve.js";

const id = (n: number) => `t${String(n).padStart(7, "0")}`;
const [A, B, C, D] = [id(1), id(2), id(3), id(4)];

const task = (who: string, ...steps: SubjectSpec["steps"][number][]): SubjectSpec => ({
  id: who,
  steps: [{ type: "created", data: { title: `task ${who}` } }, ...steps],
});
const dup = (of: string) => ({ type: "closed", data: { of } });
const link = (to: string) => ({ type: "linked", data: { to, rel: "depends-on" } });

const record = (status: string, effective: string | null, resolution?: string): ForeignRecord => ({
  status,
  display: `?${status}`,
  title: `${status} record`,
  effective,
  ...(resolution === undefined ? {} : { resolution }),
});

describe("the end of the record that stands in", () => {
  async function graph(specs: readonly SubjectSpec[], there?: Map<string, ForeignRecord>) {
    return resolveRelations({
      logs: [{ kind: taskKind, log: await foldSpecs(taskKind, specs) }],
      sources: new Map(
        there === undefined ? [] : [["platform", { kind: "tasks", subjects: there }]],
      ),
    });
  }

  it("is the last record of the chain, in the same log", async () => {
    const g = await graph([task(A, link(B)), task(B, dup(C)), task(C, dup(D)), task(D)]);
    const [l] = g.forward("tasks", A);
    const end = l?.target.status === "found" ? l.target.end : null;
    expect(end?.id).toBe(B);
    expect(end === null ? null : g.standInEnd(end)).toEqual(g.end("tasks", D));
    expect(g.standInEnd(g.end("tasks", D) as never)).toBeNull();
  });

  it("is nothing for a chain that ends at a missing record, or in a cycle", async () => {
    const missing = await graph([task(A, dup(B)), task(B, dup(C))]);
    expect(missing.standInEnd(missing.end("tasks", A) as never)).toBeNull();
    const cycle = await graph([task(A, dup(B)), task(B, dup(A))]);
    expect(cycle.standInEnd(cycle.end("tasks", A) as never)).toBeNull();
  });

  it("is the record a source says is in force, when the source has it", async () => {
    const there = new Map([
      [B, record("closed", C, "duplicate")],
      [C, record("open", C)],
      [D, record("closed", id(9), "duplicate")],
    ]);
    const g = await graph(
      [task(A, link(`platform:${B}`), link(`platform:${C}`), link(`platform:${D}`))],
      there,
    );
    const ends = g
      .forward("tasks", A)
      .map((l) => (l.target.status === "found" ? l.target.end : null));
    expect(ends.map((e) => (e === null ? "-" : (g.standInEnd(e)?.id ?? "none")))).toEqual([
      C, // B is closed as a duplicate of C
      "none", // C stands for itself
      "none", // D's stand-in isn't in the source
    ]);
    expect(g.standInEnd(ends[0] as never)).toMatchObject({
      source: "platform",
      state: "open",
      display: "?open",
    });
  });
});
