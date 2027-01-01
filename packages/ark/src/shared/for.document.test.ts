import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runArkCli } from "../test-support/ark-mcp.js";
import { type ForFixture, forRepo } from "../test-support/for-fixture.js";
import { runAdrCli, runIssues } from "../test-support/for-fixture-tools.js";
import type { RecordDocument, RecordEntry } from "./record.js";

// `ark for --json`: the `ark-record/v1` document, and that its records are the ones `adr for` and
// `issues for` list, with their own entries unchanged under `data`.

let f: ForFixture;
beforeAll(async () => {
  f = await forRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

const ALL = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "README.md", "lib/x.ts"];

function forDoc(...args: string[]): RecordDocument {
  const r = runArkCli(f.repo, ["for", ...args, "--json"]);
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as RecordDocument;
}

interface KindFor {
  readonly paths: readonly {
    readonly path: string;
    readonly tracked: boolean;
    readonly decisions?: readonly { readonly id: string; readonly via: unknown }[];
    readonly issues?: readonly { readonly id: string; readonly via: unknown }[];
    readonly unresolved: readonly {
      readonly ref: string;
      readonly line: number;
      readonly reason: string;
    }[];
  }[];
}
/** What `adr for` or `issues for` prints under --json. */
function kindFor(kind: "adr" | "issues", ...args: string[]): KindFor {
  const r =
    kind === "adr"
      ? runAdrCli(f.repo, ["for", ...args, "--json"])
      : runIssues(f.repo, ["for", ...args, "--json"]);
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as KindFor;
}

describe("ark for --json", { timeout: 60_000 }, () => {
  it("is an ark-record/v1 document of exactly logs and records", () => {
    const doc = forDoc("src/a.ts");
    expect(Object.keys(doc)).toEqual(["format", "logs", "records"]);
    expect(doc.format).toBe("ark-record/v1");
    expect(doc.logs.map((l) => [l.kind, l.root, l.ref, l.source])).toEqual([
      ["adr", "docs/adr", null, null],
      ["issues", "docs/issues", null, null],
    ]);
  });

  it("gives each record the header, its kind's own entry under data, and what matched under match", () => {
    const doc = forDoc("src/a.ts");
    const superseded = doc.records.find((r) => r.id === f.decision.old) as RecordEntry;
    expect(Object.keys(superseded)).toEqual([
      "kind",
      "id",
      "display",
      "title",
      "state",
      "scope",
      "links",
      "warning",
      "data",
      "match",
    ]);
    expect(superseded).toMatchObject({
      kind: "adr",
      display: "ADR-0002",
      title: "Use cron",
      state: "superseded",
      scope: ["src/a.ts"],
      match: { path: "src/a.ts", tracked: true, via: [{ type: "glob", glob: "src/a.ts" }] },
    });
    expect(superseded.warning).toMatch(/^SUPERSEDED by ADR-0003/);
    const anchored = doc.records.find((r) => r.id === f.issue.anchored) as RecordEntry;
    expect(anchored).toMatchObject({
      kind: "issues",
      display: "?4",
      state: "open",
      scope: [],
      match: { path: "src/a.ts", tracked: true, via: [{ type: "anchor", line: 2 }] },
    });
  });

  it("returns the records `adr for` and `issues for` list, in their order, with their entries unchanged", () => {
    const doc = forDoc(...ALL);
    const adr = kindFor("adr", ...ALL);
    const issues = kindFor("issues", ...ALL);
    // Requested path order, then the kinds' order, then each kind's own order.
    const expected = ALL.flatMap((_, i) => [
      ...(adr.paths[i]?.decisions ?? []).map((d) => ({ kind: "adr", path: adr.paths[i]?.path, d })),
      ...(issues.paths[i]?.issues ?? []).map((d) => ({
        kind: "issues",
        path: issues.paths[i]?.path,
        d,
      })),
    ]);
    expect(doc.records.map((r) => [r.kind, r.match?.path, r.data])).toEqual(
      expected.map((e) => [e.kind, e.path, e.d]),
    );
    expect(doc.records.map((r) => r.match?.via)).toEqual(expected.map((e) => e.d.via));
    expect(doc.records.length).toBeGreaterThan(10);
  });

  it("holds the records of a path given more than once once, as `adr for` lists its paths", () => {
    const args = ["src/a.ts", "src/b.ts", "./src/a.ts", "nope"];
    const doc = forDoc(...args);
    expect(doc).toEqual(forDoc("src/a.ts", "src/b.ts", "nope"));
    expect(doc.records.map((r) => r.match?.path)).not.toContain("");
    expect(kindFor("adr", ...args).paths.map((p) => p.path)).toEqual([
      "src/a.ts",
      "src/b.ts",
      "nope",
    ]);
  });

  it("says in match that a path is tracked, as `adr for` does", () => {
    const doc = forDoc("src/a.ts");
    expect(doc.records.every((r) => r.match?.tracked === true)).toBe(true);
    expect(kindFor("adr", "src/a.ts").paths[0]?.tracked).toBe(true);
  });

  it("includes closed issues that an anchor names with --all, as `issues for --all` does", () => {
    const without = forDoc("src/c.ts");
    expect(without.records.map((r) => r.id)).not.toContain(f.issue.done);
    const all = forDoc("src/c.ts", "--all");
    const closed = all.records.find((r) => r.id === f.issue.done) as RecordEntry;
    expect(closed).toMatchObject({ kind: "issues", state: "closed" });
    expect(closed.warning).toMatch(/^CLOSED/);
    expect(all.records.map((r) => r.id)).toEqual(
      [
        ...(kindFor("adr", "src/c.ts").paths[0]?.decisions ?? []),
        ...(kindFor("issues", "src/c.ts", "--all").paths[0]?.issues ?? []),
      ].map((d) => d.id),
    );
  });

  it("lists unresolved anchors on the log they were read for", () => {
    const doc = forDoc("src/d.ts", "src/a.ts");
    expect(doc.logs.map((l) => [l.kind, l.unresolved])).toEqual([
      ["adr", [{ path: "src/d.ts", ref: "zzzzzzzz", line: 1, reason: "not-found" }]],
      ["issues", [{ path: "src/d.ts", ref: "yyyyyyyy", line: 2, reason: "not-found" }]],
    ]);
    const adr = kindFor("adr", "src/d.ts", "src/a.ts").paths[0]?.unresolved;
    expect(adr).toEqual([{ ref: "zzzzzzzz", line: 1, reason: "not-found" }]);
  });

  it("resolves links from both sides, over every log", () => {
    const doc = forDoc("src/a.ts");
    const wide = doc.records.find((r) => r.id === f.decision.wide) as RecordEntry;
    expect(wide.links.map((l) => [l.direction, l.relation, l.kind, l.display])).toContainEqual([
      "backward",
      "implements",
      "issues",
      "?4",
    ]);
    const anchored = doc.records.find((r) => r.id === f.issue.anchored) as RecordEntry;
    expect(anchored.links.map((l) => [l.direction, l.relation, l.kind, l.display])).toEqual([
      ["forward", "implements", "adr", "ADR-0001"],
    ]);
  });

  it("narrows to one kind with --kind, whose links still resolve over every log", () => {
    const doc = forDoc("src/a.ts", "--kind", "adr");
    expect(doc.logs.map((l) => l.kind)).toEqual(["adr"]);
    expect(new Set(doc.records.map((r) => r.kind))).toEqual(new Set(["adr"]));
    const wide = doc.records.find((r) => r.id === f.decision.wide) as RecordEntry;
    expect(wide.links.map((l) => l.display)).toContain("?4");
    expect(doc.records.map((r) => r.id)).toEqual(
      (kindFor("adr", "src/a.ts").paths[0]?.decisions ?? []).map((d) => d.id),
    );
  });

  it("reads as of --ref", () => {
    const then = forDoc("src/a.ts", "--ref", f.before);
    const adr = kindFor("adr", "src/a.ts", "--ref", f.before);
    expect(then.records.filter((r) => r.kind === "adr").map((r) => r.id)).toEqual(
      (adr.paths[0]?.decisions ?? []).map((d) => d.id),
    );
    expect(then.logs.every((l) => l.commit === f.before)).toBe(true);
    expect(then.records.some((r) => r.id === f.issue.anchored)).toBe(false);
  });
});
