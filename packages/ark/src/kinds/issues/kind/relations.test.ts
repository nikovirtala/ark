import { writableRelations } from "@nikovirtala/ledger";
import { relationSchemaProblems } from "@nikovirtala/ledger/testing";
import { describe, expect, it } from "vitest";
import { ISSUE_REF, issueKind, LOCAL_ID, RELS } from "../kind.js";
import { projectionDifferences, readOwnRelations } from "../test-support/relations.js";

describe("the relations issues declares", () => {
  const decl = issueKind.def.relations;

  it("are the ones an issue has today", () => {
    expect(Object.entries(decl?.relations ?? {}).map(([name, r]) => [name, r.to, r.max])).toEqual([
      // `plan` is read, and not written, by this version (ARK-52, ARK-53, ARK-58).
      ["part-of", ["issues", "plan"], 1],
      ["depends-on", ["issues"], undefined],
      ["relates-to", ["issues", "plan"], undefined],
      ["implements", ["adr"], undefined],
      ["duplicate-of", ["issues"], 1],
    ]);
    expect(decl?.relations["part-of"]?.keeps).toEqual({ plan: ["phase"] });
    expect(decl?.relations["relates-to"]?.keeps).toBeUndefined();
    expect(decl?.standIn).toBe("duplicate-of");
    // A source may be named `issues` (adr 0.12 allows it), so the name is no prefix of its own.
    expect(decl?.prefix).toBeUndefined();
    expect(Object.keys(decl?.events ?? {})).toEqual([
      "opened",
      "linked",
      "unlinked",
      "closed",
      "reopened",
    ]);
  });

  it("agree with the event schemas, in both directions", () => {
    expect(
      relationSchemaProblems(issueKind, {
        refPatterns: [ISSUE_REF, LOCAL_ID],
        data: { closed: { resolution: "duplicate" } },
      }),
    ).toEqual([]);
    expect(decl?.events.linked?.carries).toEqual([...RELS]);
    expect(decl?.events.unlinked?.carries).toEqual([...RELS]);
  });
});

describe("the relations a person can write on an issue", () => {
  it("are the four of `linked`, and not the duplicate that closing sets", () => {
    expect(writableRelations(issueKind)).toEqual([
      "part-of",
      "depends-on",
      "relates-to",
      "implements",
    ]);
    expect([...writableRelations(issueKind)].sort()).toEqual([...RELS].sort());
    expect(writableRelations(issueKind, { to: "adr" })).toEqual(["implements"]);
    expect(writableRelations(issueKind, { to: "issues" })).toEqual([
      "part-of",
      "depends-on",
      "relates-to",
    ]);
    // The relations that may point at a plan. A link command still writes none (ARK-58).
    expect(writableRelations(issueKind, { to: "plan" })).toEqual(["part-of", "relates-to"]);
    expect(issueKind.def.relations?.relations).toHaveProperty("duplicate-of");
    expect(issueKind.def.relations?.linkEvent).toBe("linked");
    expect(issueKind.def.relations?.unlinkEvent).toBe("unlinked");
  });
});

describe("ark's own logs", () => {
  it("have the links that issues' and adr's own projections have, forwards and backwards", async () => {
    const read = await readOwnRelations();
    expect(read.issues.size).toBeGreaterThan(100);
    expect(projectionDifferences(read)).toEqual([]);
    expect(read.graph.problems).toEqual([]);
    // The logs have each kind of link, so the comparison above isn't over nothing.
    const rels = new Set(
      [...read.issues.keys()].flatMap((id) => read.graph.forward("issues", id).map((l) => l.rel)),
    );
    // No issue of ark's is closed as a duplicate yet; the generated logs cover `duplicate-of`.
    expect([...rels]).toEqual(
      expect.arrayContaining(["depends-on", "implements", "part-of", "relates-to"]),
    );
    const resolved = [...read.issues.keys()]
      .flatMap((id) => read.graph.forward("issues", id))
      .filter((l) => l.rel === "implements" && l.target.status === "found");
    expect(resolved.length).toBeGreaterThan(50);
  });
});
