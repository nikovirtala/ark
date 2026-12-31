import { describe, expect, it } from "vitest";
import { KINDS } from "./kinds.js";
import { freeNameProblem, type KindForms, refOverlaps, registeredForms } from "./refs.js";
import { formOf, PLAN_FORMS, realForms } from "./test-support/ref-kinds.js";

describe("the forms of the registered kinds (ARK-54)", () => {
  it("are declared by every kind, with the id forms the design lists", async () => {
    const forms = await registeredForms();
    expect(forms.map((k) => k.name)).toEqual(KINDS.map((k) => k.name));
    expect(forms.map((k) => [k.name, k.forms.map((f) => [f.name, f.category])])).toEqual([
      [
        "adr",
        [
          ["adr-number", "specific"],
          ["bare-number", "bare-number"],
        ],
      ],
      [
        "issues",
        [
          ["issue-number", "specific"],
          ["bare-number", "bare-number"],
        ],
      ],
    ]);
  });

  it("don't overlap: no two kinds declare specific patterns that match the same text", async () => {
    expect(refOverlaps(await registeredForms())).toEqual([]);
  });

  it("are the ones the helper here copies", async () => {
    expect((await registeredForms()).map((k) => [k.name, k.forms])).toEqual(
      realForms.map((k) => [k.name, k.forms]),
    );
  });
});

describe("refOverlaps", () => {
  const kind = (name: string, ...forms: ReturnType<typeof formOf>[]): KindForms => ({
    name,
    forms,
  });
  const adr = kind("adr", formOf("adr-number", "specific", /^adr-[0-9]+$/i, ["ADR-12"]));

  it("finds two kinds whose specific patterns match the same text", () => {
    const clash = kind("rfc", formOf("rfc-number", "specific", /^(?:rfc|adr)-[0-9]+$/i, ["RFC-3"]));
    expect(refOverlaps([adr, clash])).toEqual([
      {
        text: "ADR-12",
        a: { kind: "adr", form: "adr-number" },
        b: { kind: "rfc", form: "rfc-number" },
      },
    ]);
  });

  it("finds it when only the second kind's sample fits the first kind's pattern", () => {
    const clash = kind("rfc", formOf("rfc-number", "specific", /^[a-z]+-[0-9]+$/i, ["adr-7"]));
    expect(refOverlaps([adr, clash])).toHaveLength(1);
  });

  it("finds nothing for kinds with separate patterns", () => {
    const rfc = kind("rfc", formOf("rfc-number", "specific", /^rfc-[0-9]+$/i, ["RFC-3"]));
    expect(refOverlaps([adr, rfc])).toEqual([]);
  });

  it("lets two kinds each have a bare number, and a free name fit other patterns", () => {
    const bare = formOf("bare-number", "bare-number", /^[0-9]+$/, ["12"]);
    const name = formOf("name", "free-name", /^[a-z][a-z0-9-]*$/, ["adr-12", "rfc"]);
    expect(refOverlaps([kind("a", bare), kind("b", bare)])).toEqual([]);
    expect(refOverlaps([adr, kind("plan", name)])).toEqual([]);
  });

  it("finds the same overlap in the real kinds when one declares the other's pattern", () => {
    const [adrForms, issuesForms] = realForms;
    const clash = {
      name: "issues",
      forms: [
        ...(issuesForms?.forms ?? []),
        formOf("also-adr", "specific", /^adr-[0-9]+$/i, ["adr-1"]),
      ],
    };
    expect(refOverlaps([adrForms as KindForms, clash]).map((o) => o.b.form)).toEqual(["also-adr"]);
  });
});

describe("freeNameProblem (ARK-56): an example plan kind with free names", () => {
  const others = realForms;
  const plan: KindForms = { name: "plan", forms: PLAN_FORMS };
  const all = [...others, plan];

  it("accepts session-views", () => {
    expect(freeNameProblem("session-views", "plan", all)).toBeNull();
  });

  it("refuses payments, which is an id", () => {
    expect(freeNameProblem("payments", "plan", all)).toBe(
      '"payments" is an id; a name can\'t be one',
    );
  });

  it.each([
    ["adr-12", "adr-number", "adr"],
    ["ADR-0012", "adr-number", "adr"],
    ["?12", "issue-number", "issues"],
    ["12", "bare-number", "adr"],
  ])("refuses %s, which fits the form %s of %s", (name, form, kind) => {
    expect(freeNameProblem(name, "plan", all)).toBe(
      `"${name}" fits the form ${form} of ${kind}; a name can't fit a form of another kind`,
    );
  });

  it("doesn't count the forms of the kind that makes the name", () => {
    expect(freeNameProblem("session-views", "plan", [plan])).toBeNull();
  });

  it("refuses a name that fits another free-name kind's pattern", () => {
    const wiki: KindForms = {
      name: "wiki",
      forms: [formOf("wiki-name", "free-name", /^[a-z-]+$/, ["home"])],
    };
    expect(freeNameProblem("session-views", "plan", [plan, wiki])).toContain("wiki-name");
  });
});
