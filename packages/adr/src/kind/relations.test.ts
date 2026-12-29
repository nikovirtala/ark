import { writableRelations } from "@nikovirtala/ledger";
import { relationSchemaProblems } from "@nikovirtala/ledger/testing";
import { describe, expect, it } from "vitest";
import { adrKind, REF } from "../kind.js";
import { LINK_RELS, projectionDifferences, readOwnRelations } from "../test-support/relations.js";

describe("the relations adr declares", () => {
  const decl = adrKind.def.relations;

  it("are the ones a decision has today", () => {
    expect(Object.keys(decl?.relations ?? {})).toEqual([
      "relates-to",
      "refines",
      "depends-on",
      "supersedes",
      "superseded-by",
    ]);
    expect(Object.values(decl?.relations ?? {}).map((r) => r.to)).toEqual(Array(5).fill(["adr"]));
    expect(decl?.relations["superseded-by"]?.max).toBe(1);
    expect(decl?.standIn).toBe("superseded-by");
    // `adr` is a name no source may take (ADR-0035).
    expect(decl?.prefix).toBe(true);
    expect(Object.keys(decl?.events ?? {})).toEqual(["proposed", "superseded", "linked"]);
  });

  it("agree with the event schemas, in both directions", () => {
    expect(relationSchemaProblems(adrKind, { refPatterns: [REF] })).toEqual([]);
    expect(decl?.events.linked?.carries).toEqual(LINK_RELS);
  });
});

describe("the relations a person can write on a decision", () => {
  it("are the three the design names, and none that other events set", () => {
    expect(writableRelations(adrKind)).toEqual(["relates-to", "refines", "depends-on"]);
    expect(writableRelations(adrKind, { to: "adr" })).toEqual([
      "relates-to",
      "refines",
      "depends-on",
    ]);
    expect(writableRelations(adrKind, { to: "plan" })).toEqual([]);
    expect(adrKind.def.relations?.linkEvent).toBe("linked");
    // adr has no event that removes a link, so a decision can't be unlinked.
    expect(adrKind.def.relations?.unlinkEvent).toBeUndefined();
  });
});

describe("ark's own decision log", () => {
  it("has the links that adr's own projection has, forwards and backwards", async () => {
    const { views, graph } = await readOwnRelations();
    expect(views.size).toBeGreaterThan(30);
    expect(projectionDifferences(views, graph)).toEqual([]);
    expect(graph.problems).toEqual([]);
    // The log has every kind of link, so the comparison above isn't over nothing.
    const rels = new Set(
      [...views.keys()].flatMap((id) => graph.forward("adr", id).map((l) => l.rel)),
    );
    expect([...rels].sort()).toEqual(
      ["refines", "supersedes", "superseded-by"].sort().concat(["relates-to"]).sort(),
    );
  });
});
