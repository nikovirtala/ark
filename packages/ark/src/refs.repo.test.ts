import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedDecision } from "./kinds/adr/test-support/cli.js";
import { seedIssue } from "./kinds/issues/test-support/cli.js";
import { loadRefKinds, type RefKind, resolveRef } from "./refs.js";

// A repository with ADR-0001 and ?1, both through the libraries: the bare number 1 names both.
describe("resolveRef over a repository with ADR-0001 and ?1", { timeout: 120_000 }, () => {
  let repo: TempRepo;
  let adr: string;
  let issue: string;
  let kinds: readonly RefKind[];
  beforeAll(async () => {
    repo = await createTempRepo({ files: { "README.md": "readme\n" } });
    adr = await seedDecision(repo, "Use Postgres", { accept: true });
    issue = await seedIssue(repo, "Fix the thing");
    kinds = await loadRefKinds({ cwd: repo.root, env: repo.env });
  });
  afterAll(async () => {
    await repo.dispose();
  });

  it("reads the kinds the repository has", () => {
    expect(kinds.map((k) => k.name)).toEqual(["adr", "issues"]);
  });

  it("exits 2 for the bare number, listing both", () => {
    expect(() => resolveRef("1", { kinds })).toThrow(
      "1 matches ADR-0001 and ?1; run ark adr show 1 or ark issues show 1, or write ADR-1 or '?1'",
    );
  });

  it("resolves what the message tells a person to write", () => {
    expect(resolveRef("ADR-1", { kinds })).toMatchObject({ kind: "adr", id: adr });
    expect(resolveRef("?1", { kinds })).toMatchObject({ kind: "issues", id: issue });
  });

  it("resolves the bare number once --kind or a relation narrows it", () => {
    expect(resolveRef("1", { kinds, narrow: ["adr"] })).toMatchObject({ kind: "adr", id: adr });
    expect(resolveRef("1", { kinds, narrow: ["issues"] })).toMatchObject({
      kind: "issues",
      id: issue,
    });
  });

  it("resolves a canonical id, whichever kind has it", () => {
    expect(resolveRef(adr, { kinds })).toMatchObject({ kind: "adr", id: adr, display: "ADR-0001" });
    expect(resolveRef(issue, { kinds })).toMatchObject({
      kind: "issues",
      id: issue,
      display: "?1",
    });
  });

  it("refuses a number that no kind has", () => {
    expect(() => resolveRef("2", { kinds })).toThrow("unknown ref 2");
  });
});
