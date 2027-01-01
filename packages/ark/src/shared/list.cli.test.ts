import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAdr } from "../kinds/adr/test-support/cli.js";
import { runIssues } from "../kinds/issues/test-support/cli.js";
import { runArkCli } from "../test-support/ark-mcp.js";
import { AS_NIKO, type ListFixture, listRepo } from "../test-support/list-fixture.js";

// `ark list` as a person runs it, on the repository of the worked example "My open bugs" (the
// design's "Shared verbs"): a decision superseded and one accepted, three bugs of niko's, one of
// them in progress and one closed. The built `ark` runs, as the other CLI tests of this package do.
//
// In the repository, ADR-0001 stands for the example's ADR-0011, ADR-0002 for ADR-0012, and ?1, ?2
// and ?3 for ?12, ?13 and ?14.

let f: ListFixture;
beforeAll(async () => {
  f = await listRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

interface Doc {
  readonly format: string;
  readonly logs: {
    readonly kind: string;
    readonly source: string | null;
    readonly ref: string | null;
    readonly inactive_omitted?: number;
  }[];
  readonly records: {
    readonly kind: string;
    readonly display: string;
    readonly state: string;
    readonly data: Record<string, unknown>;
    readonly match?: { readonly new_events: string[] };
  }[];
}

const ark = (...args: string[]) => runArkCli(f.repo, ["list", ...args], { env: AS_NIKO });
function json(...args: string[]): Doc {
  const r = ark(...args, "--json");
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as Doc;
}
const shown = (d: Doc) => d.records.map((r) => r.display);
const omitted = (d: Doc) => Object.fromEntries(d.logs.map((l) => [l.kind, l.inactive_omitted]));

describe("ark list: the rows of the worked example", { timeout: 60_000 }, () => {
  it("lists the active records of each kind, and counts what each log left out", () => {
    const d = json();
    expect(d.format).toBe("ark-record/v1");
    expect(shown(d)).toEqual(["ADR-0002", "?2", "?1"]);
    expect(d.records.map((r) => r.state)).toEqual(["accepted", "in-progress", "open"]);
    expect(d.logs.map((l) => l.kind)).toEqual(["adr", "issues"]);
    expect(omitted(d)).toEqual({ adr: 1, issues: 1 });
  });

  it("prints the records and what the default left out", () => {
    const r = ark();
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    const lines = r.stdout.split("\n");
    expect(lines).toHaveLength(6);
    expect(lines[0]).toMatch(/^ADR-0002 {2}\S+ {2}accepted +Use queues$/);
    expect(lines[1]).toMatch(/^\?2 +in-progress +Crash on load {2}\[type:bug\]$/);
    expect(lines[2]).toMatch(/^\?1 +open +Crash on save {2}\[type:bug\]$/);
    expect(lines[3]).toBe("");
    expect(lines[4]).toBe(
      "1 inactive adr omitted, 1 inactive issues omitted (use --all to include)",
    );
    expect(lines[5]).toBe("");
  });

  it("lists an open bug of niko's for state + label + assignee me, as the person acted for", () => {
    const d = json("--state", "open", "--label", "type:bug", "--assignee", "me");
    expect(shown(d)).toEqual(["?1"]);
    // The states were chosen, so nothing was left out by default.
    expect(omitted(d)).toEqual({ adr: undefined, issues: undefined });
  });

  it("lists every bug, in every state, for label + --all", () => {
    const d = json("--label", "type:bug", "--all");
    expect(shown(d)).toEqual(["?2", "?1", "?3"]);
    expect(d.records.map((r) => r.state)).toEqual(["in-progress", "open", "closed"]);
    expect(omitted(d)).toEqual({ adr: undefined, issues: undefined });
    expect(ark("--label", "type:bug", "--all").stdout).not.toMatch(/omitted/);
  });

  it("refuses a state that neither kind has, and names the states of both", () => {
    const r = ark("--state", "done");
    expect(r).toEqual({
      status: 2,
      stdout: "",
      stderr:
        'ark: error: unknown --state "done"; the states are adr: proposed, accepted, rejected, withdrawn, deprecated, superseded; issues: open, in-progress, closed\n',
    });
  });

  it("lists what changed since main, in any state", () => {
    const d = json("--since", "main");
    expect(shown(d)).toEqual(["ADR-0001", "?3"]);
    expect(d.records.map((r) => r.state)).toEqual(["superseded", "closed"]);
    expect(d.records.map((r) => r.match)).toEqual([
      { new_events: ["superseded"] },
      { new_events: ["closed"] },
    ]);
    // Nothing is "left out" when `--since` chose the states.
    expect(omitted(d)).toEqual({ adr: undefined, issues: undefined });
    const text = ark("--since", "main");
    expect(text.status).toBe(0);
    const lines = text.stdout.split("\n");
    expect(lines[0]).toMatch(/^Changed since main \([0-9a-f]{7}\):$/);
    expect(lines[1]).toMatch(
      /^ADR-0001 +\S+ +superseded +Use cron +→ ADR-0002 {2}\[new: superseded\]$/,
    );
    expect(lines[2]).toMatch(/^\?3 +closed +Crash on exit {2}\[type:bug\] {2}\[new: closed\]$/);
    expect(lines).toHaveLength(4);
  });

  it("applies --state to --since, as the kinds do", () => {
    expect(shown(json("--since", "main", "--state", "closed"))).toEqual(["?3"]);
  });

  it("prints nothing at all when nothing changed since the revision", () => {
    expect(ark("--since", "HEAD")).toEqual({ status: 0, stdout: "", stderr: "" });
    expect(shown(json("--since", "HEAD"))).toEqual([]);
  });

  it("lists the repository as of --ref", () => {
    // On main the first decision isn't superseded and the third issue is open.
    const d = json("--ref", "main");
    expect(shown(d)).toEqual(["ADR-0001", "ADR-0002", "?2", "?1", "?3"]);
    expect(omitted(d)).toEqual({ adr: 0, issues: 0 });
    expect(d.logs.map((l) => l.ref)).toEqual(["main", "main"]);
  });
});

describe("ark list: the kinds' own documents", { timeout: 60_000 }, () => {
  it("returns under data what each kind's own list command returns for the record", () => {
    const d = json("--all");
    const adr = JSON.parse(runAdr(f.repo, ["list", "--json"]).stdout) as {
      decisions: { id: string }[];
    };
    const issues = JSON.parse(runIssues(f.repo, ["list", "--all", "--json"]).stdout) as {
      issues: { id: string }[];
    };
    const own = new Map([...adr.decisions, ...issues.issues].map((v) => [v.id, v]));
    expect(d.records).toHaveLength(5);
    for (const r of d.records) expect(r.data).toEqual(own.get(r.data.id as string));
  });

  it("gives each record the header of the shared shape, with its links from both sides", () => {
    const d = json("--all");
    const old = d.records.find((r) => r.display === "ADR-0001") as unknown as Record<
      string,
      unknown
    >;
    expect(Object.keys(old)).toEqual([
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
    expect(old).toMatchObject({
      kind: "adr",
      id: f.decision.old,
      title: "Use cron",
      state: "superseded",
      scope: [],
      warning: expect.stringMatching(/^SUPERSEDED by ADR-0002/),
    });
    expect(old.links).toEqual([
      expect.objectContaining({
        direction: "forward",
        relation: "superseded-by",
        status: "found",
        display: "ADR-0002",
      }),
    ]);
    const closed = d.records.find((r) => r.display === "?3") as unknown as Record<string, unknown>;
    expect(closed.warning).toMatch(/^CLOSED on \d{4}-\d\d-\d\d as done: Fixed\.$/);
  });

  it("prints the same document as --json with nothing added", () => {
    const r = ark("--json");
    expect(r.stdout.endsWith("}\n")).toBe(true);
    expect(JSON.parse(r.stdout)).toEqual(json());
    expect(r.stderr).toBe("");
  });
});

describe("ark list: --limit and --kind", { timeout: 60_000 }, () => {
  it("cuts the combined list after ordering, and still counts what the default left out", () => {
    const d = json("--limit", "2");
    expect(shown(d)).toEqual(["ADR-0002", "?2"]);
    expect(omitted(d)).toEqual({ adr: 1, issues: 1 });
    expect(shown(json("--all", "--limit", "1"))).toEqual(["ADR-0001"]);
  });

  it("lists one kind, and reads no other log into the result", () => {
    const d = json("--kind", "issues");
    expect(shown(d)).toEqual(["?2", "?1"]);
    expect(d.logs.map((l) => l.kind)).toEqual(["issues"]);
    expect(shown(json("--kind", "adr", "--state", "superseded"))).toEqual(["ADR-0001"]);
  });

  it("compares an assignee's address without regard to case", () => {
    expect(shown(json("--assignee", "NIKO@Example.com"))).toEqual(["?2", "?1"]);
    expect(shown(json("--assignee", "someone@example.com"))).toEqual([]);
  });

  it("says so when there is nothing to list", () => {
    const r = ark("--assignee", "someone@example.com");
    expect(r).toEqual({ status: 0, stdout: "No records.\n", stderr: "" });
  });
});
