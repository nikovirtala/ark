import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { listCommand as adrList } from "./kinds/adr/cli/list.js";
import { listCommand as issuesList } from "./kinds/issues/cli/list.js";
import { KINDS } from "./kinds.js";
import { filterConflicts } from "./shared/filters.js";

// What `KINDS` declares for listing (states, active states, filters) is plain data, so that reading
// it loads no kind. These tests check it against the kinds themselves, so the two can't drift.

const OWN_LIST = { adr: adrList, issues: issuesList } as const;
/** The options of a kind's own list command that `list` takes from its own inputs, not a kind's filters. */
const SHARED_OPTIONS = ["state", "status", "all", "limit", "source", "since"];

describe("what KINDS declares for listing", () => {
  it.each(KINDS)("gives $name the states of its kind", async (entry) => {
    const kind = await entry.loadKind();
    expect([...entry.states]).toEqual([...kind.def.states]);
  });

  it.each(KINDS)("gives $name the states that its kind scopes to as active", async (entry) => {
    const kind = await entry.loadKind();
    const active = kind.def.scope?.activeIn ?? [];
    expect([...entry.activeStates].sort()).toEqual([...active].sort());
    for (const s of entry.activeStates) expect(entry.states).toContain(s);
  });

  it.each(KINDS)("gives $name the filters that its own list command has", (entry) => {
    const own = OWN_LIST[entry.name as keyof typeof OWN_LIST];
    expect(own, `no list command for ${entry.name}`).toBeDefined();
    const options = Object.entries(own.options);
    for (const f of entry.filters) {
      const option = options.find(([name]) => name === f.name)?.[1];
      expect(option, `${entry.name} list has no --${f.name}`).toBeDefined();
      expect(option?.multiple === true, `--${f.name} repeats`).toBe(f.type === "string-list");
      expect((option?.value ?? "").includes("me"), `--${f.name} takes me`).toBe(f.acceptsMe);
    }
    // And no option of the command stays undeclared, which would be a filter `list` can't offer.
    const declared = new Set(entry.filters.map((f) => f.name));
    const extra = options
      .map(([name]) => name)
      .filter((n) => !SHARED_OPTIONS.includes(n) && !declared.has(n));
    expect(extra).toEqual([]);
  });

  it("declares one type for each filter name across the kinds", () => {
    expect(filterConflicts(KINDS)).toEqual([]);
  });

  it("declares what the design says for adr and issues", () => {
    const by = Object.fromEntries(KINDS.map((k) => [k.name, k]));
    expect(by.adr?.activeStates).toEqual(["proposed", "accepted"]);
    expect(by.adr?.filters).toEqual([]);
    expect(by.issues?.activeStates).toEqual(["open", "in-progress"]);
    expect(by.issues?.filters.map((f) => [f.name, f.type, f.acceptsMe])).toEqual([
      ["label", "string-list", false],
      ["assignee", "string-list", true],
    ]);
  });

  it("imports no runtime code at load", () => {
    const text = readFileSync(new URL("./kinds.ts", import.meta.url), "utf8");
    const imports = [...text.matchAll(/^import\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gms)];
    expect(imports.map((m) => m[1])).toEqual([]);
    expect(text).not.toMatch(/^import\s+["']/m);
  });
});
