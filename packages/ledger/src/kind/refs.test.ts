import { describe, expect, it } from "vitest";
import { KindDefinitionError } from "../errors.js";
import { NO_NUMBERING, type Numbering } from "../fold/numbering.js";
import { defineKind } from "./define.js";
import {
  numberRefForm,
  type RefContext,
  type RefForm,
  refFormsProblem,
  shellQuote,
} from "./refs.js";

const numbers = (entries: Record<number, string>): Numbering => ({
  available: true,
  reason: null,
  ref: "refs/heads/main",
  commit: null,
  byId: new Map(Object.entries(entries).map(([n, id]) => [id, Number(n)])),
  byNumber: new Map(Object.entries(entries).map(([n, id]) => [Number(n), id])),
});
const context = (ids: readonly string[], numbering: Numbering): RefContext => ({
  subjects: new Set(ids),
  numbering,
  state: () => null,
});

const issueNumber = numberRefForm({
  name: "issue-number",
  category: "specific",
  pattern: /^\?0*([1-9][0-9]{0,8})$/,
  samples: ["?12"],
  spell: (n) => `?${n}`,
});

describe("shellQuote", () => {
  it.each([
    ["12", "12"],
    ["ADR-12", "ADR-12"],
    ["session-views/2.4", "session-views/2.4"],
    ["?12", "'?12'"],
    ["a b", "'a b'"],
    ["it's", `'it'\\''s'`],
  ])("writes %s as %s", (text, quoted) => {
    expect(shellQuote(text)).toBe(quoted);
  });
});

describe("numberRefForm", () => {
  const ctx = context(["k3f9q8a1"], numbers({ 12: "k3f9q8a1", 13: "zzzzzzzz" }));

  it("resolves a number to the subject that has it", () => {
    expect(issueNumber.resolve("?012", ctx)).toEqual({ ok: true, target: { id: "k3f9q8a1" } });
  });

  it("fails with not-found for a number nobody has, or whose subject didn't fold", () => {
    expect(issueNumber.resolve("?99", ctx)).toEqual({ ok: false, reason: "not-found" });
    expect(issueNumber.resolve("?13", ctx)).toEqual({ ok: false, reason: "not-found" });
  });

  it("fails with numbers-unavailable when the log has no numbers", () => {
    expect(issueNumber.resolve("?12", context([], NO_NUMBERING))).toEqual({
      ok: false,
      reason: "numbers-unavailable",
    });
  });

  it("writes a hint that is safe to type in a shell", () => {
    expect(issueNumber.formatHint({ id: "k3f9q8a1", display: "?12", number: 12 })).toBe("'?12'");
    expect(issueNumber.formatHint({ id: "k3f9q8a1", display: "k3f9q8a1", number: null })).toBe(
      "k3f9q8a1",
    );
  });
});

describe("refFormsProblem", () => {
  const form = (patch: Partial<RefForm>): RefForm => ({ ...issueNumber, ...patch });
  it("accepts a valid list", () => {
    expect(refFormsProblem([issueNumber])).toBeNull();
  });

  it.each([
    ["a name twice", [issueNumber, issueNumber], '"issue-number" is declared twice'],
    ["a sticky pattern", [form({ pattern: /^\?1$/y })], "must not have the g or y flag"],
    ["a pattern for part of a text", [form({ pattern: /\?1/, samples: ["?1"] })], "whole text"],
    ["a specific form with no sample", [form({ samples: [] })], "needs samples"],
    ["a sample the pattern refuses", [form({ samples: ["12"] })], "doesn't match its pattern"],
    [
      "a bare number with letters",
      [form({ category: "bare-number", pattern: /^a1$/, samples: ["a1"] })],
      "must be digits",
    ],
    [
      "two bare numbers",
      [
        form({ name: "a", category: "bare-number", pattern: /^[0-9]+$/, samples: ["1"] }),
        form({ name: "b", category: "bare-number", pattern: /^[0-9]+$/, samples: ["1"] }),
      ],
      "more than one bare-number",
    ],
  ])("refuses %s", (_what, forms, message) => {
    expect(refFormsProblem(forms)).toContain(message);
  });
});

describe("defineKind with refForms", () => {
  const base = {
    name: "task",
    schema: "task/v1",
    states: ["open"],
    events: { opened: { data: { type: "object" }, allowedIn: [], to: "open" } },
    initial: "opened",
    reduce: () => null,
    project: (s: { id: string }) => s.id,
    body: "none",
    layout: { bodies: null, events: "events" },
    defaultRoot: "tasks",
    options: undefined,
  } as const;

  it("keeps the forms on the definition", () => {
    const kind = defineKind({ ...base, refForms: [issueNumber] } as never);
    expect(kind.def.refForms).toEqual([issueNumber]);
  });

  it("throws for forms that are invalid", () => {
    expect(() => defineKind({ ...base, refForms: [issueNumber, issueNumber] } as never)).toThrow(
      KindDefinitionError,
    );
  });
});
