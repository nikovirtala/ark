import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runArkCli } from "../test-support/ark-mcp.js";
import { AS_NIKO, type ListFixture, listRepo } from "../test-support/list-fixture.js";

// The filters the kinds declare, and how many inactive matches each log left out, on a repository
// that has more to leave out than the worked example: a proposed decision with no number, and a
// fourth issue, open, labelled `type:feature`, assigned to someone else.

let f: ListFixture;
beforeAll(async () => {
  f = await listRepo({ extra: true });
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

interface Doc {
  readonly logs: { readonly kind: string; readonly inactive_omitted?: number }[];
  readonly records: { readonly display: string; readonly kind: string }[];
}
const run = (...args: string[]) => runArkCli(f.repo, ["list", ...args], { env: AS_NIKO });
function json(...args: string[]): Doc {
  const r = run(...args, "--json");
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as Doc;
}
const shown = (d: Doc) => d.records.map((r) => r.display);
const omitted = (d: Doc) => Object.fromEntries(d.logs.map((l) => [l.kind, l.inactive_omitted]));
const NO_NUMBER = (): string => f.decision.proposed ?? "";

describe("ark list: the default, with more in the repository", { timeout: 60_000 }, () => {
  it("lists each kind's active states, in the kind's own order", () => {
    const d = json();
    // adr: by number, then the unnumbered ones; issues: in progress, open, by number.
    expect(shown(d)).toEqual(["ADR-0002", NO_NUMBER(), "?2", "?1", "?4"]);
    expect(omitted(d)).toEqual({ adr: 1, issues: 1 });
  });

  it("counts, in each log, the records that matched every other filter and only their state left out", () => {
    const d = json("--label", "type:bug");
    expect(shown(d)).toEqual(["?2", "?1"]);
    // adr declares no label, so it has no match to leave out; the closed bug is the issues log's.
    expect(omitted(d)).toEqual({ adr: 0, issues: 1 });
    expect(run("--label", "type:bug").stdout).toMatch(
      /\n1 inactive issues omitted \(use --all to include\)\n$/,
    );
    expect(run("--label", "type:bug").stdout).not.toMatch(/adr/);
  });

  it("counts none for a filter that leaves the inactive records out already", () => {
    expect(omitted(json("--label", "type:feature"))).toEqual({ adr: 0, issues: 0 });
    expect(run("--label", "type:feature").stdout).not.toMatch(/omitted/);
  });

  it("ANDs the filters, and a label that no issue has leaves nothing", () => {
    expect(shown(json("--label", "type:bug", "--label", "type:feature"))).toEqual([]);
    expect(shown(json("--label", "type:bug", "--assignee", "other@example.com"))).toEqual([]);
    expect(omitted(json("--label", "type:bug", "--assignee", "other@example.com"))).toEqual({
      adr: 0,
      issues: 0,
    });
  });

  it("leaves adr with no match when an assignee is given, and lists the person's issues", () => {
    const d = json("--assignee", "me");
    expect(shown(d)).toEqual(["?2", "?1"]);
    expect(d.records.every((r) => r.kind === "issues")).toBe(true);
    expect(omitted(d)).toEqual({ adr: 0, issues: 1 });
  });

  it("lists someone else's issue for their address", () => {
    expect(shown(json("--assignee", "other@example.com"))).toEqual(["?4"]);
  });

  it("ORs the states and ANDs the rest", () => {
    expect(shown(json("--state", "open", "--state", "closed"))).toEqual(["?1", "?4", "?3"]);
    expect(shown(json("--state", "open", "--state", "closed", "--label", "type:bug"))).toEqual([
      "?1",
      "?3",
    ]);
    // `accepted` is adr's and `open` is issues': each record is in its own kind's states.
    expect(shown(json("--state", "accepted", "--state", "open"))).toEqual(["ADR-0002", "?1", "?4"]);
  });

  it("counts nothing left out when the states were chosen, and lists the inactive ones asked for", () => {
    const d = json("--state", "superseded", "--state", "closed");
    expect(shown(d)).toEqual(["ADR-0001", "?3"]);
    expect(omitted(d)).toEqual({ adr: undefined, issues: undefined });
  });

  it("names each log that left records out, with its count, and how to include them", () => {
    expect(run().stdout).toMatch(
      /\n\n1 inactive adr omitted, 1 inactive issues omitted \(use --all to include\)\n$/,
    );
    expect(run("--kind", "adr").stdout).toMatch(
      /\n\n1 inactive adr omitted \(use --all to include\)\n$/,
    );
  });

  it("lists every record, in every state, with --all", () => {
    const d = json("--all");
    expect(shown(d)).toEqual(["ADR-0001", "ADR-0002", NO_NUMBER(), "?2", "?1", "?4", "?3"]);
    expect(omitted(d)).toEqual({ adr: undefined, issues: undefined });
  });
});
