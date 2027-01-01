import { describe, expect, it } from "vitest";
import { KINDS } from "../kinds.js";
import {
  declaredFilters,
  declaresAll,
  type FilterDecl,
  filterConflicts,
  filterHelpRows,
  filterOptions,
  filterSchema,
  filterValues,
  resolveMe,
  stateProblem,
  statesFor,
  wantsMe,
} from "./filters.js";

// The declarations that `list` and `search` read (ARK-34 to ARK-36), on their own: no repository.

const LABEL: FilterDecl = {
  name: "label",
  type: "string-list",
  value: "<label>",
  help: "only with this label",
  acceptsMe: false,
};
const ASSIGNEE: FilterDecl = {
  name: "assignee",
  type: "string-list",
  value: "<who|me>",
  help: "only assigned to <who>; me is you",
  acceptsMe: true,
};

const adr = {
  name: "adr",
  states: ["proposed", "accepted", "superseded"],
  activeStates: ["proposed", "accepted"],
  filters: [],
};
const issues = {
  name: "issues",
  states: ["open", "in-progress", "closed"],
  activeStates: ["open", "in-progress"],
  filters: [LABEL, ASSIGNEE],
};

describe("filterConflicts", () => {
  it("finds none among the kinds ark runs", () => {
    expect(filterConflicts(KINDS)).toEqual([]);
  });

  it("finds none when two kinds declare a name with one type", () => {
    const plan = { name: "plan", filters: [{ ...LABEL, help: "plans with this label" }] };
    expect(filterConflicts([issues, plan])).toEqual([]);
  });

  it("names the filter and both kinds when two kinds give one name different types", () => {
    const plan = { name: "plan", filters: [{ ...LABEL, type: "string" as const }] };
    expect(filterConflicts([adr, issues, plan])).toEqual([
      "filter label is a string-list in issues and a string in plan; one name takes one type",
    ]);
  });

  it("reports each conflicting kind", () => {
    const a = { name: "a", filters: [{ ...LABEL, type: "string" as const }] };
    const b = { name: "b", filters: [{ ...LABEL, type: "string" as const }, ASSIGNEE] };
    const c = { name: "c", filters: [{ ...ASSIGNEE, type: "string" as const }] };
    expect(filterConflicts([issues, a, b, c])).toEqual([
      "filter label is a string-list in issues and a string in a; one name takes one type",
      "filter label is a string-list in issues and a string in b; one name takes one type",
      "filter assignee is a string-list in issues and a string in c; one name takes one type",
    ]);
  });
});

describe("what the kinds declare", () => {
  it("lists the filters of all kinds once each, in the order they are declared", () => {
    expect(declaredFilters(KINDS).map((f) => f.name)).toEqual(["label", "assignee"]);
    expect(declaredFilters([issues, { filters: [{ ...LABEL, help: "again" }] }])).toEqual([
      LABEL,
      ASSIGNEE,
    ]);
  });

  it("makes a repeatable string option of a list, and a plain one of a string", () => {
    expect(filterOptions([LABEL, { ...ASSIGNEE, type: "string" }])).toEqual({
      label: { type: "string", multiple: true, value: "<label>", help: "only with this label" },
      assignee: {
        type: "string",
        multiple: false,
        value: "<who|me>",
        help: "only assigned to <who>; me is you",
      },
    });
    expect(filterHelpRows([LABEL])).toEqual([["--label <label>", "only with this label"]]);
  });

  it("makes an optional array input of a list, and a string input of a string", () => {
    expect(filterSchema([LABEL, { ...ASSIGNEE, type: "string" }])).toEqual({
      label: {
        type: "array",
        description: "only with this label",
        items: { type: "string", minLength: 1, maxLength: 200 },
        minItems: 1,
        maxItems: 20,
      },
      assignee: {
        type: "string",
        description: "only assigned to <who>; me is you",
        minLength: 1,
        maxLength: 200,
      },
    });
  });

  it("reads the values of the filters from what the CLI parsed or the tool was given", () => {
    const filters = [LABEL, ASSIGNEE];
    expect(filterValues(filters, { label: ["a", "b"], kind: "x", assignee: [] })).toEqual({
      label: ["a", "b"],
    });
    expect(filterValues(filters, { assignee: "me" })).toEqual({ assignee: ["me"] });
    expect(filterValues(filters, {})).toEqual({});
  });
});

describe("me", () => {
  it("is asked for only by a filter that accepts it", () => {
    expect(wantsMe([LABEL, ASSIGNEE], { assignee: ["me"] })).toBe(true);
    expect(wantsMe([LABEL, ASSIGNEE], { label: ["me"] })).toBe(false);
    expect(wantsMe([LABEL, ASSIGNEE], { assignee: ["a@b.c"] })).toBe(false);
  });

  it("is replaced by the address in the filters that accept it, and nowhere else", () => {
    expect(
      resolveMe([LABEL, ASSIGNEE], { label: ["me"], assignee: ["x@y.z", "me"] }, "n@e.c"),
    ).toEqual({ label: ["me"], assignee: ["x@y.z", "n@e.c"] });
  });
});

describe("a kind that doesn't declare a filter (ARK-36)", () => {
  it("can't match a call that gives it", () => {
    expect(declaresAll(adr, { label: ["a"] })).toBe(false);
    expect(declaresAll(issues, { label: ["a"], assignee: ["b"] })).toBe(true);
    expect(declaresAll(adr, {})).toBe(true);
  });
});

describe("the states of a call (ARK-34, ARK-47)", () => {
  const none = { states: [], all: false, since: false };

  it("are the kind's active ones by default", () => {
    expect([...(statesFor(adr, none) ?? [])]).toEqual(["proposed", "accepted"]);
  });

  it("are every state with all, or with since", () => {
    expect(statesFor(adr, { ...none, all: true })).toBeNull();
    expect(statesFor(adr, { ...none, since: true })).toBeNull();
  });

  it("are the ones given, even with since", () => {
    expect([...(statesFor(adr, { ...none, states: ["superseded"], since: true }) ?? [])]).toEqual([
      "superseded",
    ]);
  });

  it("refuse state with include_inactive", () => {
    expect(stateProblem([adr], { ...none, states: ["accepted"], all: true })).toBe(
      "state can't be combined with include_inactive",
    );
    expect(
      stateProblem(
        [adr],
        { ...none, states: ["accepted"], all: true },
        { state: "--state", all: "--all" },
      ),
    ).toBe("--state can't be combined with --all");
  });

  it("refuse a state that no kind has, and name the states of each kind", () => {
    expect(stateProblem([adr, issues], { ...none, states: ["open", "done"] })).toBe(
      'unknown state "done"; the states are adr: proposed, accepted, superseded; issues: open, in-progress, closed',
    );
  });

  it("accept a state that some kind has", () => {
    expect(stateProblem([adr, issues], { ...none, states: ["open", "accepted"] })).toBeNull();
    expect(stateProblem([adr, issues], none)).toBeNull();
  });
});
