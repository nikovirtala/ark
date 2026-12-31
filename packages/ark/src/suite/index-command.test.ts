import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { ark, type DualRepo, dualRepo, runAdr, runIssues } from "../test-support/ark-suite.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

const COMMITTED = '[log]\nindex = "committed"\n';
/** Both logs keep a committed index; `extra` follows each config. */
async function dual(extra = ""): Promise<DualRepo> {
  const d = await dualRepo({ adr: COMMITTED + extra, issues: COMMITTED + extra });
  repos.push(d.repo);
  return d;
}
const subject = async (r: TempRepo): Promise<string> =>
  Buffer.from((await r.git.run(["log", "-1", "--format=%s"])).stdout)
    .toString()
    .trim();
const status = async (r: TempRepo): Promise<string> =>
  Buffer.from((await r.git.run(["status", "--porcelain"])).stdout).toString();

/** Makes the committed index of each log in `roots` differ from what its events render. */
async function stale(r: TempRepo, ...roots: string[]): Promise<void> {
  for (const root of roots) {
    const path = `${root}/index.md`;
    await r.write(path, `${await readFile(join(r.root, path), "utf8")}\nstale\n`);
    await r.stage(path);
  }
  await r.commit("chore: stale indexes");
}

describe("ark index", { timeout: 120_000 }, () => {
  it("regenerates the index of every log, committing each when the log's auto_commit says so", async () => {
    const d = await dual("\n[policy]\nauto_commit = true\n");
    await stale(d.repo, "docs/adr", "docs/issues");
    const r = await ark(d.repo, ["index"]);
    expect(r.code).toBe(0);
    expect(r.stdout.split("\n").filter((l) => l !== "")).toEqual([
      expect.stringMatching(/^Committed docs\/adr\/index\.md as [0-9a-f]{7}$/),
      expect.stringMatching(/^Committed docs\/issues\/index\.md as [0-9a-f]{7}$/),
    ]);
    expect(await status(d.repo)).toBe("");
    for (const root of ["docs/adr", "docs/issues"]) {
      expect(await readFile(join(d.repo.root, root, "index.md"), "utf8")).not.toContain("stale");
    }
    expect((await ark(d.repo, ["index"])).stdout).toBe(
      "docs/adr/index.md is up to date\ndocs/issues/index.md is up to date\n",
    );
  });

  it("only stages with --no-commit, and commits with --commit and -m, whatever auto_commit says", async () => {
    const d = await dual();
    await stale(d.repo, "docs/adr", "docs/issues");
    const staged = await ark(d.repo, ["index", "--no-commit"]);
    expect(staged.code).toBe(0);
    expect(staged.stdout).toMatch(/docs\/adr\/index\.md/);
    expect(staged.stdout).toMatch(/docs\/issues\/index\.md/);
    expect(await status(d.repo)).toContain("M  docs/adr/index.md");
    expect(await status(d.repo)).toContain("M  docs/issues/index.md");
    await stale(d.repo, "docs/adr");
    const done = await ark(d.repo, ["index", "--commit", "-m", "docs: index"]);
    expect(done.code).toBe(0);
    expect(await subject(d.repo)).toBe("docs: index");
  });

  it("checks every index and exits 1 if any is stale, as that log's own check does", async () => {
    const d = await dual();
    expect(await ark(d.repo, ["index", "--check"])).toEqual({
      code: 0,
      stdout: "docs/adr/index.md is up to date\ndocs/issues/index.md is up to date\n",
      stderr: "",
    });
    await stale(d.repo, "docs/issues");
    const out = await ark(d.repo, ["index", "--check"]);
    expect(out.code).toBe(1);
    expect(out.stdout).toMatch(/^docs\/adr\/index\.md is up to date\n.*\[index\/stale\]/s);
    const json = await ark(d.repo, ["index", "--check", "--json"]);
    const doc = JSON.parse(json.stdout) as {
      format: string;
      ok: boolean;
      logs: { kind: string; fresh: boolean }[];
    };
    expect(doc).toMatchObject({ format: "ark-index/v1", ok: false });
    expect(doc.logs.map((l) => [l.kind, l.fresh])).toEqual([
      ["adr", true],
      ["issues", false],
    ]);
    expect(runAdr(d.repo, ["index", "--check"]).status).toBe(0);
    expect(runIssues(d.repo, ["index", "--check"]).status).toBe(1);
  });

  it("reads the tree of --ref with --check, and refuses --ref without it", async () => {
    const d = await dual();
    await stale(d.repo, "docs/adr");
    expect((await ark(d.repo, ["index", "--check", "--ref", "HEAD~1"])).code).toBe(0);
    expect((await ark(d.repo, ["index", "--check", "--ref", "HEAD"])).code).toBe(1);
    expect(await ark(d.repo, ["index", "--ref", "HEAD"])).toEqual({
      code: 2,
      stdout: "",
      stderr: "ark: error: ark index writes the work tree; use --ref only with --check\n",
    });
  });

  it("refuses --merge with a usage error that names each log's own", async () => {
    const d = await dual();
    const r = await ark(d.repo, ["index", "--merge"]);
    expect(r).toEqual({
      code: 2,
      stdout: "",
      stderr:
        "ark: error: ark index does not take --merge: git merges one file at a time, so a merge driver is a log's own; use ark adr index --merge and ark issues index --merge\n",
    });
    const driver = await ark(d.repo, [
      "index",
      "--merge",
      "--",
      "a",
      "b",
      "c",
      "7",
      "p",
      "S",
      "X",
      "Y",
    ]);
    expect(driver.code).toBe(2);
    expect(driver.stderr).toContain("ark adr index --merge");
    expect(JSON.parse((await ark(d.repo, ["index", "--merge", "--json"])).stdout)).toMatchObject({
      format: "ark-error/v1",
      error: { code: "usage" },
    });
  });

  it("refuses what a kind's index refuses, before it writes anything", async () => {
    const d = await dual();
    for (const [args, message] of [
      [["--check", "--commit"], "--check writes nothing; drop --commit and --message"],
      [["--check", "-m", "x"], "--check writes nothing; drop --commit and --message"],
      [["-m", "x", "--no-commit"], "--message can't be used with --no-commit"],
    ] as const) {
      const r = await ark(d.repo, ["index", ...args]);
      expect([r.code, r.stderr]).toEqual([2, `ark: error: ${message}\n`]);
    }
    // -m with no commit asked for: the first log would commit, the second would not; nothing is written.
    const mixed = await dualRepoMixed();
    await stale(mixed.repo, "docs/adr", "docs/issues");
    const r = await ark(mixed.repo, ["index", "-m", "docs: x"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toBe(
      "ark: error: --message needs --commit (or [policy] auto_commit = true)\n",
    );
    expect(await status(mixed.repo)).toBe("");
    expect(await ark(d.repo, ["index", "extra"])).toMatchObject({ code: 2 });
  });

  it("is what the kind prints when the repository has one kind", async () => {
    const d = await dual();
    await d.repo.git.run(["rm", "-rq", "docs/issues"]);
    await d.repo.commit("chore: drop issues");
    const viaArk = await ark(d.repo, ["index", "--check", "--json"]);
    const viaAdr = runAdr(d.repo, ["index", "--check", "--json"]);
    expect(viaArk.code).toBe(viaAdr.status);
    expect((JSON.parse(viaArk.stdout) as { logs: unknown[] }).logs).toEqual([
      { kind: "adr", ...JSON.parse(viaAdr.stdout) },
    ]);
  });

  it("exits 2 in a repository with no log, naming the commands that start one", async () => {
    const d = await dual();
    await d.repo.git.run(["rm", "-rq", "docs"]);
    await d.repo.commit("chore: drop logs");
    expect(await ark(d.repo, ["index", "--check"])).toEqual({
      code: 2,
      stdout: "",
      stderr:
        "ark: error: this repository has no adr or issues log; start one with ark adr init and ark issues init\n",
    });
  });
});

describe("ark index where a committed index is opt-in", { timeout: 120_000 }, () => {
  const head = async (r: TempRepo): Promise<string> =>
    Buffer.from((await r.git.run(["rev-parse", "HEAD"])).stdout)
      .toString()
      .trim();

  /** adr keeps a committed index; issues has no config, so its index is "none". */
  async function mixed(): Promise<DualRepo> {
    const d = await dualRepo({ adr: COMMITTED });
    repos.push(d.repo);
    return d;
  }

  it("regenerates and commits the logs that keep an index, and skips the others", async () => {
    const d = await mixed();
    await stale(d.repo, "docs/adr");
    const r = await ark(d.repo, ["index", "--commit"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/^Committed docs\/adr\/index\.md as [0-9a-f]{7}\n$/);
    expect(r.stderr).toBe(
      'ark: warning: skipped issues: it has no [log] index = "committed" in issues.toml\n',
    );
    expect(await status(d.repo)).toBe("");
    expect(
      Buffer.from((await d.repo.git.run(["ls-files", "docs/issues/index.md"])).stdout).toString(),
    ).toBe("");
    const json = JSON.parse((await ark(d.repo, ["index", "--json", "--commit"])).stdout) as {
      ok: boolean;
      logs: { kind: string }[];
      skipped: unknown[];
    };
    expect(json.ok).toBe(true);
    expect(json.logs.map((l) => l.kind)).toEqual(["adr"]);
    expect(json.skipped).toEqual([{ kind: "issues", reason: "no committed index" }]);
  });

  it("checks the logs that keep an index, and skips the others", async () => {
    const d = await mixed();
    const fresh = await ark(d.repo, ["index", "--check"]);
    expect(fresh.code).toBe(0);
    expect(fresh.stdout).toBe("docs/adr/index.md is up to date\n");
    expect(fresh.stderr).toContain("skipped issues");
    await stale(d.repo, "docs/adr");
    const out = await ark(d.repo, ["index", "--check"]);
    expect(out.code).toBe(1);
    expect(out.stdout).toContain("[index/stale]");
  });

  it("exits 2 before it writes or commits anything when no log keeps an index", async () => {
    const d = await dualRepo();
    repos.push(d.repo);
    const before = await head(d.repo);
    for (const args of [["index", "--commit"], ["index"], ["index", "--check"]]) {
      expect(await ark(d.repo, args)).toEqual({
        code: 2,
        stdout: "",
        stderr:
          'ark: error: no log here keeps a committed index; set [log] index = "committed" in adr.toml or issues.toml\n',
      });
    }
    expect(await head(d.repo)).toBe(before);
    expect(await status(d.repo)).toBe("");
  });
});

/** adr commits its writes (auto_commit) and issues doesn't. */
async function dualRepoMixed(): Promise<DualRepo> {
  const d = await dualRepo({
    adr: `${COMMITTED}\n[policy]\nauto_commit = true\n`,
    issues: `${COMMITTED}\n[policy]\nauto_commit = false\n`,
  });
  repos.push(d.repo);
  return d;
}
