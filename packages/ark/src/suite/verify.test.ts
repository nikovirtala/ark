import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { runAdr } from "../kinds/adr/test-support/cli.js";
import { runIssues } from "../kinds/issues/test-support/cli.js";
import {
  ark,
  type DualRepo,
  dualRepo,
  failOn,
  ruleList,
  strayFile,
} from "../test-support/ark-suite.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function dual(o: Parameters<typeof dualRepo>[0] = {}): Promise<DualRepo> {
  const d = await dualRepo(o);
  repos.push(d.repo);
  return d;
}

/** Makes one `identity/stray-file` warning in the decision's directory of the log at `root`. */
async function warn(d: DualRepo, root: string, subject: string): Promise<void> {
  await d.repo.write(strayFile(root, subject), "x\n");
  await d.repo.stage(strayFile(root, subject));
  await d.repo.commit("chore: stray file");
}

describe("ark verify", { timeout: 120_000 }, () => {
  it("reports both logs in one report and exits 0 when both are clean", async () => {
    const d = await dual();
    expect(await ark(d.repo, ["verify"])).toEqual({
      code: 0,
      stdout: "No findings.\n",
      stderr: "",
    });
    const json = await ark(d.repo, ["verify", "--json"]);
    expect(json.code).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual({
      format: "ledger-findings/v1",
      ok: true,
      summary: { errors: 0, warnings: 0 },
      findings: [],
    });
    expect((await ark(d.repo, ["verify", "--format", "json"])).stdout).toBe(json.stdout);
  });

  it("puts the findings of both logs in one report, in text, json and github", async () => {
    const d = await dual();
    // An accepted decision's body changed (an error of adr), and a stray file in an issue (a warning of issues).
    await appendFile(join(d.repo.root, `docs/adr/decisions/${d.decision}-use-postgres.md`), "x\n");
    await warn(d, "docs/issues", d.issue);
    const text = await ark(d.repo, ["verify"]);
    expect(text.code).toBe(1);
    expect(text.stdout).toMatch(/error: .*\[body\/hash-mismatch\]/);
    expect(text.stdout).toMatch(/warning: .*\[identity\/stray-file\]/);
    expect(text.stdout).toMatch(/1 error, 1 warning\n$/);

    const json = JSON.parse((await ark(d.repo, ["verify", "--json"])).stdout) as {
      ok: boolean;
      summary: unknown;
      findings: { rule: string; kind: string | null }[];
    };
    expect(json.ok).toBe(false);
    expect(json.summary).toEqual({ errors: 1, warnings: 1 });
    expect(json.findings.map((f) => [f.rule, f.kind]).sort()).toEqual([
      ["body/hash-mismatch", "decision"],
      ["identity/stray-file", "issue"],
    ]);

    const github = await ark(d.repo, ["verify", "--format", "github"]);
    expect(github.code).toBe(1);
    expect(github.stdout).toMatch(/^::error file=.*title=body\/hash-mismatch::/m);
    expect(github.stdout).toMatch(/^::warning file=.*title=identity\/stray-file::/m);
  });

  it("applies each log's own fail_on: a warning fails only the log that fails on warnings", async () => {
    const strict = await dual({ adr: failOn("warning"), issues: failOn("error") });
    await warn(strict, "docs/issues", strict.issue);
    // The warning is in issues, which fails on errors only: both pass.
    const passes = await ark(strict.repo, ["verify", "--json"]);
    expect(passes.code).toBe(0);
    expect(JSON.parse(passes.stdout)).toMatchObject({
      ok: true,
      summary: { errors: 0, warnings: 1 },
    });
    // The same warning in adr, which fails on warnings: exit 1, and `ok` is false.
    await warn(strict, "docs/adr", strict.decision);
    const fails = await ark(strict.repo, ["verify", "--json"]);
    expect(fails.code).toBe(1);
    expect(JSON.parse(fails.stdout)).toMatchObject({
      ok: false,
      summary: { errors: 0, warnings: 2 },
    });
    // Through a kind, each log judges as it always did.
    expect(runAdr(strict.repo, ["verify"]).status).toBe(1);
    expect(runIssues(strict.repo, ["verify"]).status).toBe(0);
  });

  it("exits 1 when either log fails, whichever it is", async () => {
    const d = await dual({ adr: failOn("error"), issues: failOn("warning") });
    await warn(d, "docs/issues", d.issue);
    const issuesFails = await ark(d.repo, ["verify"]);
    expect(issuesFails.code).toBe(1);
    expect(issuesFails.stdout).toMatch(/warning: .*\[identity\/stray-file\]/);
    expect(runAdr(d.repo, ["verify"]).status).toBe(0);
    expect(runIssues(d.repo, ["verify"]).status).toBe(1);
  });

  it("is what the kinds report when the repository has one kind", async () => {
    const d = await dual();
    await d.repo.git.run(["rm", "-rq", "docs/issues"]);
    await d.repo.commit("chore: drop issues");
    await appendFile(join(d.repo.root, `docs/adr/decisions/${d.decision}-use-postgres.md`), "x\n");
    const viaArk = await ark(d.repo, ["verify"]);
    const viaAdr = runAdr(d.repo, ["verify"]);
    expect([viaArk.code, viaArk.stdout]).toEqual([viaAdr.status, viaAdr.stdout]);
    const jsonArk = await ark(d.repo, ["verify", "--json"]);
    expect(jsonArk.stdout).toBe(runAdr(d.repo, ["verify", "--json"]).stdout);
  });

  it("exits 2 in a repository with no log, naming the commands that start one", async () => {
    const d = await dual();
    await d.repo.git.run(["rm", "-rq", "docs"]);
    await d.repo.commit("chore: drop logs");
    const r = await ark(d.repo, ["verify"]);
    expect(r).toEqual({
      code: 2,
      stdout: "",
      stderr:
        "ark: error: this repository has no adr or issues log; start one with ark adr init and ark issues init\n",
    });
    const json = await ark(d.repo, ["verify", "--json"]);
    expect(JSON.parse(json.stdout)).toMatchObject({
      format: "ark-error/v1",
      error: { code: "usage" },
    });
  });

  it("validates its flags as adr verify and issues verify do", async () => {
    const d = await dual();
    const cases: readonly [readonly string[], string][] = [
      [["--staged", "--base", "main"], "--staged can't be combined with --base or --ref"],
      [["--staged", "--ref", "HEAD"], "--staged can't be combined with --base or --ref"],
      [["--base", " "], "--base must not be empty"],
      [["--format", "xml"], "--format must be text, json or github"],
      [["--json", "--format", "github"], "--json can't be combined with --format github"],
    ];
    for (const [args, message] of cases) {
      const r = await ark(d.repo, ["verify", ...args]);
      expect([r.code, r.stderr]).toEqual([2, `ark: error: ${message}\n`]);
      expect(runAdr(d.repo, ["verify", ...args]).stderr).toBe(`adr: error: ${message}\n`);
      expect(runIssues(d.repo, ["verify", ...args]).stderr).toBe(`issues: error: ${message}\n`);
    }
  });

  it("reads the index with --staged: both logs' staged changes, and no more", async () => {
    const d = await dual();
    expect((await ark(d.repo, ["verify", "--staged"])).stdout).toBe("No findings.\n");
    await warn(d, "docs/adr", d.decision);
    const path = strayFile("docs/issues", d.issue);
    await d.repo.write(path, "x\n");
    await d.repo.stage(path);
    const staged = await ark(d.repo, ["verify", "--staged", "--json"]);
    expect(ruleList(staged.stdout)).toEqual(["identity/stray-file"]);
  });

  it("reads the tree of --ref and the range of --base", async () => {
    const d = await dual();
    const clean = "HEAD";
    await warn(d, "docs/adr", d.decision);
    expect(ruleList((await ark(d.repo, ["verify", "--json"])).stdout)).toEqual([
      "identity/stray-file",
    ]);
    expect(
      ruleList((await ark(d.repo, ["verify", "--json", "--ref", `${clean}~1`])).stdout),
    ).toEqual([]);
    expect(
      ruleList((await ark(d.repo, ["verify", "--json", "--base", `${clean}~1`])).stdout),
    ).toEqual(["identity/stray-file"]);
    expect((await ark(d.repo, ["verify", "--ref", "nope"])).code).toBe(2);
  });
});
