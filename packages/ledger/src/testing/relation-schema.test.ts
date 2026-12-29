import { describe, expect, it } from "vitest";
import type { RelationDeclaration } from "../kind/relations.js";
import type { AnyKind } from "../kind/types.js";
import { noteKind, taskKind } from "./relation-kinds.js";
import { relationSchemaProblems } from "./relation-schema.js";

const REF = "^(?:[a-z][a-z0-9-]*:)?[0-9a-hjkmnp-tv-z]{8}$";
const o = { refPatterns: [REF], data: { closed: {} } };

/** The kind with its declaration changed by `change`. */
function altered(kind: AnyKind, change: (d: RelationDeclaration) => Partial<RelationDeclaration>) {
  const relations = kind.def.relations as RelationDeclaration;
  return {
    ...kind,
    def: { ...kind.def, relations: { ...relations, ...change(relations) } },
  } as AnyKind;
}
const events = (d: RelationDeclaration, change: Record<string, unknown>) => ({
  events: { ...d.events, ...change } as RelationDeclaration["events"],
});

describe("relationSchemaProblems", () => {
  it("finds the example kinds' declarations to agree with their schemas", () => {
    expect(relationSchemaProblems(taskKind, o)).toEqual([]);
    expect(relationSchemaProblems(noteKind, o)).toEqual([]);
  });

  it("finds a relation that the schema has and the declaration doesn't carry", () => {
    const kind = altered(taskKind, (d) =>
      events(d, { linked: { ...d.events.linked, carries: ["part-of", "depends-on"] } }),
    );
    expect(relationSchemaProblems(kind, o)).toEqual([
      "linked (rel implements): reads implements, which it doesn't carry",
    ]);
  });

  it("finds a relation that the declaration carries and the schema doesn't have", () => {
    const kind = altered(taskKind, (d) =>
      events(d, { linked: { ...d.events.linked, carries: [...TASK_CARRIES, "duplicate-of"] } }),
    );
    expect(relationSchemaProblems(kind, o)).toEqual([
      "linked: carries duplicate-of, which its rel enum (part-of, depends-on, implements) doesn't have",
    ]);
  });

  it("finds a reference the declaration doesn't read, and a read without a reference", () => {
    const unread = altered(taskKind, (d) => events(d, { closed: undefined }));
    expect(relationSchemaProblems(unread, { ...o, data: {} })).toEqual([
      "closed: the schema has of, which hold references; the declaration doesn't read them",
    ]);
    const extra = altered(taskKind, (d) =>
      events(d, {
        reopened: { carries: ["part-of"], add: () => [{ rel: "part-of", to: "t0000001" }] },
      }),
    );
    expect(relationSchemaProblems(extra, o)).toEqual([
      "reopened: declared as carrying links, but its schema has no reference",
    ]);
  });

  it("finds a read that leaves a reference out or invents one", () => {
    const left = altered(taskKind, (d) =>
      events(d, { created: { ...d.events.created, add: () => [] } }),
    );
    expect(relationSchemaProblems(left, o)).toEqual([
      "created: the reads give none, the data holds t0000001",
      "created: carries part-of, but no read gives it",
    ]);
    const invented = altered(noteKind, (d) =>
      events(d, {
        cited: {
          carries: ["cites"],
          add: () => [
            { rel: "cites", to: "t0000000" },
            { rel: "cites", to: "x" },
          ],
        },
      }),
    );
    expect(relationSchemaProblems(invented, o)).toEqual([
      "cited: the reads give t0000000, x, the data holds t0000001",
    ]);
  });

  it("needs a declaration", () => {
    const { relations: _, ...def } = taskKind.def;
    expect(relationSchemaProblems({ ...taskKind, def } as AnyKind, o)).toEqual([
      "kind task declares no relations",
    ]);
  });
});

const TASK_CARRIES = ["part-of", "depends-on", "implements"];
