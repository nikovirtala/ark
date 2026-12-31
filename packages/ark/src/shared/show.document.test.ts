import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADR_BIN, ISSUES_BIN, runArkCli } from "../test-support/ark-mcp.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark show --json`: the ark-record/v1 document (ARK-8). Its header is the same for every kind,
// its links come from both sides, and `data` is what the kind's own command prints.

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

interface Doc {
  format: string;
  logs: Record<string, unknown>[];
  records: {
    kind: string;
    id: string;
    display: string;
    title: string;
    state: string;
    scope: string[];
    links: Record<string, unknown>[];
    warning: string | null;
    data: Record<string, unknown>;
    match?: unknown;
  }[];
}

function json(bin: string | undefined, args: readonly string[]): unknown {
  const r = runArkCli(f.repo, [...args, "--json"], bin === undefined ? {} : { bin });
  expect(r.status, `${args.join(" ")}: ${r.stderr}`).toBe(0);
  return JSON.parse(r.stdout);
}
const show = (...args: string[]) => json(undefined, ["show", ...args]) as Doc;
const record = (...args: string[]) => show(...args).records[0] as Doc["records"][number];

describe("the ark-record/v1 document", { timeout: 60_000 }, () => {
  it("has a format, one entry for each log read, and one record", () => {
    const doc = show(f.decision.base);
    expect(Object.keys(doc)).toEqual(["format", "logs", "records"]);
    expect(doc.format).toBe("ark-record/v1");
    expect(doc.logs.map((l) => l.kind)).toEqual(["adr", "issues"]);
    expect(doc.records).toHaveLength(1);
  });

  it("describes each log with what its own documents say of it", () => {
    const [adr, issues] = show(f.decision.base).logs;
    expect(Object.keys(adr ?? {})).toEqual([
      "kind",
      "root",
      "ref",
      "commit",
      "numbering",
      "source",
      "unreadable",
      "unfoldable",
      "findings",
      "notes",
    ]);
    expect(adr).toMatchObject({ kind: "adr", root: "docs/adr", ref: null, source: null });
    expect(issues).toMatchObject({ kind: "issues", root: "docs/issues", ref: null, source: null });
    const own = json(ADR_BIN, ["show", f.decision.base]) as Record<string, unknown>;
    expect(adr).toMatchObject({
      root: own.root,
      ref: own.ref,
      commit: own.commit,
      numbering: own.numbering,
    });
  });

  it("gives every record the header of the design, whatever its kind, and no match", () => {
    for (const id of [f.decision.base, f.issue.impl]) {
      const r = record(id);
      expect(Object.keys(r)).toEqual([
        "kind",
        "id",
        "display",
        "title",
        "state",
        "scope",
        "links",
        "warning",
        "data",
      ]);
      expect(r).not.toHaveProperty("match");
    }
    expect(record(f.decision.base)).toMatchObject({
      kind: "adr",
      id: f.decision.base,
      display: "ADR-0001",
      title: "Use Postgres",
      state: "accepted",
      scope: [],
      warning: null,
    });
    expect(record(f.issue.impl)).toMatchObject({
      kind: "issues",
      id: f.issue.impl,
      display: "?1",
      title: "Install Postgres",
      state: "open",
      scope: [],
      warning: null,
    });
  });

  it("takes the warning from the state header, and the state and title from the record", () => {
    const old = record(f.decision.old);
    expect(old.state).toBe("superseded");
    expect(old.warning).toMatch(/^SUPERSEDED by ADR-0003 /);
    expect(old.warning).toBe((old.data.header as { warning: string }).warning);
    expect(record(f.decision.deprecated).warning).toMatch(/^DEPRECATED on /);
    expect(record(f.issue.blocked).warning).toMatch(/^BLOCKED by \?3 /);
    expect(record(f.issue.dup)).toMatchObject({ state: "closed" });
    expect(record(f.issue.dup).warning).toMatch(/^DUPLICATE of \?5 /);
    expect(record(f.issue.done).warning).toMatch(/^CLOSED on /);
  });

  it("takes the scope of a record that has one", () => {
    expect(record(f.issue.second).scope).toEqual(["src/*.ts"]);
    expect(record(f.issue.impl).scope).toEqual([]);
  });
});

describe("the links of a record, from both sides", { timeout: 60_000 }, () => {
  const issueEnd = (display: string, id: string, title: string) => ({
    kind: "issues",
    source: null,
    id,
    display,
    title,
    state: "open",
    resolution: null,
  });

  it("lists on a decision the issues that implement it, which its log doesn't say", () => {
    const links = record(f.decision.base).links;
    expect(links).toEqual([
      {
        direction: "backward",
        relation: "implements",
        keeps: {},
        status: "found",
        ...issueEnd("?1", f.issue.impl, "Install Postgres"),
      },
      {
        direction: "backward",
        relation: "implements",
        keeps: {},
        status: "found",
        ...issueEnd("?2", f.issue.second, "Migrate the schema"),
      },
    ]);
  });

  it("writes nothing to the decision's log to show that", () => {
    const git = (...args: string[]) =>
      spawnSync("git", args, {
        cwd: f.repo.root,
        env: { ...process.env, ...f.repo.env },
        encoding: "utf8",
      }).stdout;
    const state = () => [
      git("status", "--porcelain"),
      git("rev-parse", "HEAD"),
      git("ls-files", "docs/adr"),
    ];
    const before = state();
    expect(before[0]).toBe("");
    show(f.decision.base);
    show("ADR-1", "--history");
    expect(state()).toEqual(before);
    // No event of the decision names an issue.
    expect(git("grep", "-l", f.issue.impl, "--", "docs/adr")).toBe("");
  });

  it("lists on an issue the decision it implements, with that decision's state", () => {
    expect(record(f.issue.impl).links).toEqual([
      {
        direction: "forward",
        relation: "implements",
        keeps: {},
        status: "found",
        kind: "adr",
        source: null,
        id: f.decision.base,
        display: "ADR-0001",
        title: "Use Postgres",
        state: "accepted",
        resolution: null,
      },
    ]);
  });

  it("lists links of both directions between issues, and what stands in for a record", () => {
    expect(record(f.issue.blocked).links).toMatchObject([
      { direction: "forward", relation: "depends-on", id: f.issue.blocker, state: "open" },
    ]);
    expect(record(f.issue.blocker).links).toMatchObject([
      { direction: "backward", relation: "depends-on", id: f.issue.blocked, display: "?4" },
    ]);
    expect(record(f.issue.dup).links).toMatchObject([
      {
        direction: "forward",
        relation: "duplicate-of",
        id: f.issue.canonical,
        display: "?5",
        state: "open",
      },
    ]);
    expect(record(f.issue.canonical).links).toMatchObject([
      {
        direction: "backward",
        relation: "duplicate-of",
        id: f.issue.dup,
        state: "closed",
        resolution: "duplicate",
      },
    ]);
    const supersedes = record(f.decision.newer).links.find((l) => l.relation === "supersedes");
    expect(supersedes).toMatchObject({
      direction: "forward",
      id: f.decision.old,
      display: "ADR-0002",
      state: "superseded",
      stand_in: { kind: "adr", id: f.decision.newer, display: "ADR-0003", state: "accepted" },
    });
    expect(record(f.decision.old).links).toContainEqual(
      expect.objectContaining({
        direction: "forward",
        relation: "superseded-by",
        id: f.decision.newer,
      }),
    );
  });

  it("leaves stand_in out of a link whose end has nothing standing for it", () => {
    for (const link of record(f.issue.impl).links) expect(link).not.toHaveProperty("stand_in");
  });

  it("has none for a record that nothing links to", () => {
    expect(record(f.issue.done).links).toEqual([]);
    expect(record(f.decision.deprecated).links).toEqual([]);
  });

  it("reads the links as of --ref: none before the issues were linked", () => {
    expect(show(f.decision.base, "--ref", f.before).records[0]?.links).toEqual([]);
    expect(show(f.issue.impl, "--ref", f.before).records[0]?.links).toEqual([]);
    expect(show(f.decision.base, "--ref", "HEAD").records[0]?.links).toHaveLength(2);
    const [adr] = show(f.decision.base, "--ref", f.before).logs;
    expect(adr).toMatchObject({ ref: f.before, commit: f.before });
  });
});

describe("data: the kind's own document, unchanged", { timeout: 120_000 }, () => {
  it.each([
    ["", []],
    ["--history", ["--history"]],
  ])("equals `adr show --json` for a decision %s", (_name, flags) => {
    for (const id of [f.decision.base, f.decision.old, f.decision.deprecated]) {
      expect(record(id, ...flags).data).toEqual(json(ADR_BIN, ["show", id, ...flags]));
    }
  });

  it.each([
    ["", []],
    ["--history", ["--history"]],
    ["--no-comments", ["--no-comments"]],
    ["--commits", ["--commits"]],
    ["--history --commits --no-comments", ["--history", "--commits", "--no-comments"]],
  ])("equals `issues show --json` for an issue %s", (_name, flags) => {
    for (const id of [f.issue.second, f.issue.blocked, f.issue.dup]) {
      expect(record(id, ...flags).data).toEqual(json(ISSUES_BIN, ["show", id, ...flags]));
    }
  });

  it("equals what the kinds print as of --ref", () => {
    expect(record(f.decision.base, "--ref", f.before).data).toEqual(
      json(ADR_BIN, ["show", f.decision.base, "--ref", f.before]),
    );
    expect(record(f.issue.impl, "--ref", f.before, "--history").data).toEqual(
      json(ISSUES_BIN, ["show", f.issue.impl, "--ref", f.before, "--history"]),
    );
  });

  it("is the kind's document whichever form named the record", () => {
    const want = json(ADR_BIN, ["show", f.decision.base]);
    for (const ref of ["ADR-1", "ADR-0001", f.decision.base]) {
      expect(record(ref).data).toEqual(want);
    }
    expect(record("?2").data).toEqual(json(ISSUES_BIN, ["show", f.issue.second]));
  });

  it("takes --commits and --no-comments for a decision, which has neither, and changes nothing", () => {
    expect(record(f.decision.base, "--commits", "--no-comments").data).toEqual(
      record(f.decision.base).data,
    );
  });

  it("leaves the output of adr show and issues show as it was", () => {
    // ARK-9: the aliases' commands know nothing of the shared header.
    const adr = json(ADR_BIN, ["show", f.decision.base]) as Record<string, unknown>;
    expect(adr.format).toBe("adr-show/v1");
    expect(adr).not.toHaveProperty("links");
    const issue = json(ISSUES_BIN, ["show", f.issue.impl]) as Record<string, unknown>;
    expect(issue.format).toBe("issues-show/v1");
    expect(issue).not.toHaveProperty("links");
  });
});
