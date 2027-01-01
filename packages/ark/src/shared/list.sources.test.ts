import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cliRepo, runAdr, seedDecision } from "../kinds/adr/test-support/cli.js";
import { type DecisionSourceFixture, decisionSource } from "../kinds/adr/test-support/sources.js";
import { seedIssue } from "../kinds/issues/test-support/cli.js";
import { type IssueSourceFixture, issueSource } from "../kinds/issues/test-support/sources.js";
import { runArkCli } from "../test-support/ark-mcp.js";

// `ark list --source`: the cached `[[sources]]` log of every kind that has an entry of that name, and
// a usage error when no chosen kind has one. The repository has one source of each kind, and a third
// name that both kinds have.

let adrSource: DecisionSourceFixture;
let issuesSource: IssueSourceFixture;
let repo: TempRepo;
const table = (name: string, kind: string, url: string) =>
  `\n[[sources]]\nname = "${name}"\nkind = "${kind}"\nurl = "${url}"\nref = "main"\n`;

beforeAll(async () => {
  adrSource = await decisionSource(["Use Aurora"]);
  issuesSource = await issueSource(["Provide the platform API"]);
  repo = await cliRepo({
    "docs/adr/adr.toml":
      table("platform", "adr", adrSource.url) + table("both", "adr", adrSource.url),
    "docs/issues/issues.toml":
      table("tracker", "issues", issuesSource.url) + table("both", "issues", issuesSource.url),
  });
  await seedDecision(repo, "Use the platform's queue");
  await seedIssue(repo, "Use the queue");
  expect(runAdr(repo, ["sources", "fetch"]).status).toBe(0);
  expect(runArkCli(repo, ["sources", "fetch"]).status).toBe(0);
}, 120_000);
afterAll(async () => {
  await repo?.dispose();
  await adrSource?.src.dispose();
  await adrSource?.bare.dispose();
  await issuesSource?.src.dispose();
  await issuesSource?.bare.dispose();
});

interface Doc {
  readonly logs: {
    readonly kind: string;
    readonly source: string | null;
    readonly inactive_omitted?: number;
  }[];
  readonly records: { readonly kind: string; readonly title: string; readonly links: unknown[] }[];
}
const list = (...args: string[]) => runArkCli(repo, ["list", ...args]);
function json(...args: string[]): Doc {
  const r = list(...args, "--json");
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as Doc;
}

describe("ark list --source", { timeout: 60_000 }, () => {
  it("lists the repository's own logs without it", () => {
    const d = json();
    expect(d.logs.map((l) => [l.kind, l.source])).toEqual([
      ["adr", null],
      ["issues", null],
    ]);
    expect(d.records.map((r) => r.title)).toEqual(["Use the platform's queue", "Use the queue"]);
  });

  it("lists a source of adr from adr alone", () => {
    const d = json("--source", "platform");
    expect(d.logs.map((l) => [l.kind, l.source, l.inactive_omitted])).toEqual([
      ["adr", "platform", 0],
    ]);
    expect(d.records.map((r) => [r.kind, r.title])).toEqual([["adr", "Use Aurora"]]);
    expect(list("--source", "platform").stdout).toMatch(/^ADR-0001 +\S+ +accepted +Use Aurora\n/);
  });

  it("lists a source of issues from issues alone", () => {
    const d = json("--source", "tracker");
    expect(d.logs.map((l) => [l.kind, l.source])).toEqual([["issues", "tracker"]]);
    expect(d.records.map((r) => [r.kind, r.title])).toEqual([
      ["issues", "Provide the platform API"],
    ]);
  });

  it("lists a source that both kinds have from both, each in its own log", () => {
    const d = json("--source", "both");
    expect(d.logs.map((l) => [l.kind, l.source])).toEqual([
      ["adr", "both"],
      ["issues", "both"],
    ]);
    expect(d.records.map((r) => r.kind)).toEqual(["adr", "issues"]);
  });

  it("leaves a source's records no links, which run over the repository's own logs", () => {
    expect(json("--source", "both").records.map((r) => r.links)).toEqual([[], []]);
  });

  it("narrows to the kind that has the source, and refuses one that hasn't", () => {
    expect(json("--source", "platform", "--kind", "adr").records).toHaveLength(1);
    const r = list("--source", "platform", "--kind", "issues");
    expect(r.status).toBe(2);
    expect(r.stderr).toBe("ark: error: unknown source platform; the sources are tracker, both\n");
  });

  it("refuses a source that no chosen kind has, and lists the ones there are", () => {
    const r = list("--source", "nope");
    expect(r).toEqual({
      status: 2,
      stdout: "",
      stderr: "ark: error: unknown source nope; the sources are platform, both, tracker\n",
    });
  });

  it("applies the filters to the source's records, and the states", () => {
    expect(json("--source", "tracker", "--label", "type:bug").records).toEqual([]);
    expect(json("--source", "platform", "--state", "proposed").records).toEqual([]);
    expect(json("--source", "tracker", "--state", "open").records).toHaveLength(1);
  });
});
