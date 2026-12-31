import { UsageError } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { resolveRef } from "./refs.js";
import {
  ADR_12,
  adrOf12,
  ISSUE_12,
  issuesOf12,
  PLAN_ID,
  planOfViews,
  TASK_ISSUE,
} from "./test-support/ref-kinds.js";

const both = [adrOf12, issuesOf12] as const;
const failure = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(UsageError);
    return (e as Error).message;
  }
  throw new Error("expected a UsageError");
};

describe("resolveRef: a bare number in a repository with ADR-0012 and ?12", () => {
  it("is a usage error that lists both, with the text of the worked example (ARK-10)", () => {
    expect(failure(() => resolveRef("12", { kinds: both }))).toBe(
      "12 matches ADR-0012 and ?12; run ark adr show 12 or ark issues show 12, or write ADR-12 or '?12'",
    );
  });

  it("names the verb that was run, and every kind when more than two match", () => {
    const other = { ...issuesOf12, name: "tickets" };
    expect(
      failure(() => resolveRef("12", { kinds: [adrOf12, issuesOf12, other], verb: "link" })),
    ).toBe(
      "12 matches ADR-0012, ?12 and ?12; run ark adr link 12, ark issues link 12 or ark tickets link 12, or write ADR-12, '?12' or '?12'",
    );
  });

  it.each([
    ["ADR-12", "adr", ADR_12],
    ["adr-0012", "adr", ADR_12],
    ["?12", "issues", ISSUE_12],
    ["?0012", "issues", ISSUE_12],
  ])("is resolved by %s alone", (input, kind, id) => {
    expect(resolveRef(input, { kinds: both })).toMatchObject({ kind, id, part: null });
  });

  it.each([
    ["adr", "adr", ADR_12, "ADR-0012"],
    ["issues", "issues", ISSUE_12, "?12"],
  ])("is resolved by --kind %s", (narrow, kind, id, display) => {
    expect(resolveRef("12", { kinds: both, narrow: [narrow] })).toEqual({
      kind,
      id,
      display,
      number: 12,
      part: null,
      form: "bare-number",
    });
  });

  it("is resolved by the relation: implements points at adr", () => {
    expect(resolveRef("12", { kinds: both, narrow: ["adr"], verb: "link" }).display).toBe(
      "ADR-0012",
    );
  });

  it("is that kind's own when the repository has one kind", () => {
    expect(resolveRef("12", { kinds: [adrOf12] }).display).toBe("ADR-0012");
    expect(resolveRef("12", { kinds: [issuesOf12] }).display).toBe("?12");
  });

  it("is an id when one exists, in every kind", () => {
    expect(resolveRef(ISSUE_12, { kinds: both })).toMatchObject({ kind: "issues", form: "id" });
    expect(resolveRef(ADR_12, { kinds: both })).toMatchObject({ kind: "adr", form: "id" });
  });
});

describe("resolveRef: refusals", () => {
  it("says what exists for a ref nobody has, and where it looked", () => {
    expect(failure(() => resolveRef("99", { kinds: both }))).toBe(
      "unknown ref 99: no record has that id, number or name",
    );
    expect(failure(() => resolveRef("?99", { kinds: both, narrow: ["adr", "issues"] }))).toBe(
      "unknown ref ?99: no record in adr or issues has that id, number or name",
    );
  });

  it("refuses a kind the repository doesn't have", () => {
    expect(failure(() => resolveRef("12", { kinds: both, narrow: ["plan"] }))).toBe(
      "unknown kind plan; this repository has adr and issues",
    );
  });

  it("refuses a number in a log that has none, telling the person to use the id", () => {
    const shallow = {
      ...adrOf12,
      context: {
        ...adrOf12.context,
        numbering: { ...adrOf12.context.numbering, available: false },
      },
    };
    expect(failure(() => resolveRef("ADR-12", { kinds: [shallow] }))).toBe(
      "numbers are unavailable in adr; use the record's id instead of ADR-12",
    );
  });

  it.each([[""], ["  "], ["a\u0000b"], ["x".repeat(65)]])("refuses %j as malformed", (input) => {
    expect(failure(() => resolveRef(input, { kinds: both }))).toMatch(/^invalid ref /);
  });

  it("refuses a qualified id", () => {
    expect(failure(() => resolveRef("other:k3f9q8a1", { kinds: both }))).toMatch(/another log/);
  });
});

describe("resolveRef: a plan kind that declares a free name, a part and a record of another kind", () => {
  const all = [adrOf12, issuesOf12, planOfViews];

  it("resolves a free name to the plan", () => {
    expect(resolveRef("session-views", { kinds: all })).toMatchObject({
      kind: "plan",
      id: PLAN_ID,
      part: null,
      form: "plan-name",
    });
  });

  it("resolves name/2 to the plan and its part 2", () => {
    expect(resolveRef("session-views/2", { kinds: all })).toMatchObject({
      kind: "plan",
      id: PLAN_ID,
      part: "2",
    });
  });

  it("resolves name/2.4 to an issue, a record of another kind, and shows it as that issue", () => {
    expect(resolveRef("session-views/2.4", { kinds: all })).toEqual({
      kind: "issues",
      id: TASK_ISSUE,
      display: "?4",
      number: 4,
      part: null,
      form: "plan-task",
    });
  });

  it("drops a record of another kind that --kind leaves out, and one that doesn't exist", () => {
    expect(failure(() => resolveRef("session-views/2.4", { kinds: all, narrow: ["adr"] }))).toMatch(
      /^unknown ref/,
    );
    expect(failure(() => resolveRef("session-views/2.9", { kinds: all }))).toMatch(/^unknown ref/);
    const noIssues = [adrOf12, planOfViews];
    expect(failure(() => resolveRef("session-views/2.4", { kinds: noIssues }))).toMatch(
      /^unknown ref/,
    );
  });

  it("leaves the numbers to adr and issues", () => {
    expect(failure(() => resolveRef("12", { kinds: all }))).toContain(
      "12 matches ADR-0012 and ?12",
    );
  });
});
