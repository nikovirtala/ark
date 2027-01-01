import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cliRepo, seedDecision } from "../kinds/adr/test-support/cli.js";
import { runArkCli } from "../test-support/ark-mcp.js";
import { AS_NIKO, type ListFixture, listRepo } from "../test-support/list-fixture.js";

// What `ark list` refuses, and how: every one is a usage error, exit 2, with nothing on stdout.

let f: ListFixture;
let adrOnly: TempRepo;
let empty: TempRepo;
beforeAll(async () => {
  f = await listRepo();
  adrOnly = await cliRepo();
  await seedDecision(adrOnly, "Use queues");
  empty = await createTempRepo({ files: { "README.md": "readme\n" } });
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
  await adrOnly.dispose();
  await empty.dispose();
});

const list = (repo: TempRepo, ...args: string[]) =>
  runArkCli(repo, ["list", ...args], { env: AS_NIKO });
const refused = (repo: TempRepo, message: string | RegExp, ...args: string[]) => {
  const r = list(repo, ...args);
  expect(r.status, r.stderr).toBe(2);
  expect(r.stdout).toBe("");
  if (typeof message === "string") expect(r.stderr).toBe(`ark: error: ${message}\n`);
  else expect(r.stderr).toMatch(message);
};

const STATES =
  "adr: proposed, accepted, rejected, withdrawn, deprecated, superseded; issues: open, in-progress, closed";

describe("ark list refuses", { timeout: 60_000 }, () => {
  it("a state that no kind has, and names the states of every kind", () => {
    refused(f.repo, `unknown --state "done"; the states are ${STATES}`, "--state", "done");
  });

  it("a state that the chosen kind doesn't have, and names the states of that kind alone", () => {
    refused(
      f.repo,
      'unknown --state "open"; the states are adr: proposed, accepted, rejected, withdrawn, deprecated, superseded',
      "--kind",
      "adr",
      "--state",
      "open",
    );
  });

  it("every state that no kind has among the ones that one has", () => {
    refused(
      f.repo,
      `unknown --state "done", "nope"; the states are ${STATES}`,
      "--state",
      "open",
      "--state",
      "done",
      "--state",
      "nope",
    );
  });

  it("--state together with --all", () => {
    refused(f.repo, "--state can't be combined with --all", "--state", "open", "--all");
  });

  it("a source that no chosen kind has", () => {
    refused(f.repo, "unknown source platform; there are no sources", "--source", "platform");
  });

  it("--source together with --since", () => {
    refused(
      f.repo,
      "--source can't be combined with --since",
      "--source",
      "platform",
      "--since",
      "main",
    );
  });

  it("--root, and says how to name one log", () => {
    refused(
      f.repo,
      "ark list does not take --root: it reads every log the repository has, and --root names one log; use `ark adr list --root …` or `ark issues list --root …`",
      "--root",
      "docs/adr",
    );
  });

  it("a kind that ark doesn't know", () => {
    refused(f.repo, 'unknown kind "plan"; the repository has adr, issues', "--kind", "plan");
  });

  it("a kind that ark knows and the repository doesn't have", () => {
    refused(adrOnly, "the repository has no issues log; it has adr", "--kind", "issues");
  });

  it("a repository with no kind, and names the commands that start one", () => {
    refused(
      empty,
      "this repository has no adr or issues log; start one with ark adr init and ark issues init",
    );
    refused(
      empty,
      "this repository has no adr or issues log; start one with ark adr init and ark issues init",
      "--all",
    );
  });

  it.each(["0", "1001", "abc", "1.5", "-1", ""])("--limit %j", (limit) => {
    refused(f.repo, "--limit must be an integer from 1 to 1000", `--limit=${limit}`);
  });

  it.each(["", " "])("--since %j, which names no revision", (rev) => {
    refused(f.repo, "--since must be a revision", `--since=${rev}`);
  });

  it("a revision that doesn't exist", () => {
    const r = list(f.repo, "--since", "no-such-branch");
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/no-such-branch/);
  });

  it("writes the refusal as ark-error/v1 with --json", () => {
    const r = list(f.repo, "--state", "done", "--json");
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout)).toMatchObject({
      format: "ark-error/v1",
      error: { code: "usage", message: expect.stringContaining('unknown --state "done"') },
    });
  });

  it("an unknown option, as every command does", () => {
    refused(f.repo, /^ark: error: .*--colour/, "--colour");
  });

  it("a record's label that no kind declares: a filter only a kind that has it can match", () => {
    // Not an error: a kind without `label` has no record that matches it (ARK-36).
    const r = list(adrOnly, "--label", "type:bug", "--json");
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({
      records: [],
      logs: [{ kind: "adr", inactive_omitted: 0 }],
    });
  });
});
