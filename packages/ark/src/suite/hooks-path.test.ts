import { chmod, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { installHooks } from "@nikovirtala/ledger";
import { legacyInstallHooks, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  ARK_VERSION,
  ark,
  type DualRepo,
  dualRepo,
  linkAdrBin,
  runAdr,
  runGit,
} from "../test-support/ark-suite.js";
import { foreignArk } from "../test-support/foreign-ark.js";

// ARK-45 (?149): with an `ark` on the PATH that isn't ark's (it exits 99 and leaves a mark), the git
// hooks that `ark hooks install` writes never start it, whether `ark` is in node_modules/.bin, is
// fetched through npx at the pinned version, or is nowhere. And a 0.12.0 install in between
// (`adr hooks install` of the old release, frozen in ledger's testing) can't change that.

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
const COMMITTED = '[log]\nindex = "committed"\n';
async function dual(): Promise<DualRepo> {
  const d = await dualRepo({ adr: COMMITTED, issues: COMMITTED });
  repos.push(d.repo);
  await linkAdrBin(d.repo.root);
  return d;
}
const EVERY = {
  "pre-commit": ["hooks", "run", "pre-commit"],
  "commit-msg": ["hooks", "trailers", "{args}"],
  "pre-push": ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
  "post-merge": ["list", "--since", "ORIG_HEAD"],
} as const;
const HOOKS = ["pre-commit", "commit-msg", "pre-push", "post-merge"];

/** Stages a note on the decision, for a commit to hook. */
const stage = (d: DualRepo, text: string) =>
  expect(runAdr(d.repo, ["note", d.decision, text, "--no-commit"]).status).toBe(0);
const message = async (r: TempRepo) =>
  Buffer.from((await r.git.run(["log", "-1", "--format=%B"])).stdout).toString("utf8");
const shim = (r: TempRepo, hook: string) =>
  readFile(join(r.git.gitDir, "hooks", hook), "utf8").catch(() => "");
const registered = async (r: TempRepo): Promise<string[]> => {
  const out: string[] = [];
  for (const hook of HOOKS) {
    const text = await shim(r, hook);
    for (const m of text.matchAll(/^# ark-register(?:-nopath)?: \{"tool":"([^"]+)"/gm)) {
      out.push(`${hook}:${m[1]}`);
    }
  }
  return out;
};

describe("the hooks ark hooks install writes, with another ark on the PATH", {
  timeout: 180_000,
}, () => {
  it("run the ark of node_modules/.bin, for a commit with its trailers, and never the foreign one", async () => {
    const d = await dual();
    const foreign = await foreignArk(d.repo);
    expect((await ark(d.repo, ["hooks", "install"])).code).toBe(0);
    stage(d, "Checked against the plan.");
    const commit = runGit(d.repo, ["commit", "-m", "docs: note"], { env: foreign.env });
    expect(commit.status, commit.stderr).toBe(0);
    // `ark hooks trailers` ran (the commit-msg hook), and it is ark's, not the foreign one.
    expect(await message(d.repo)).toContain("ADR-Event: noted");
    expect(foreign.ran()).toBe(false);
  });

  it("fail naming ark when it is nowhere, and still never run the foreign one", async () => {
    const d = await dual();
    const foreign = await foreignArk(d.repo, { npx: "fails" });
    expect((await ark(d.repo, ["hooks", "install"])).code).toBe(0);
    await rm(join(d.repo.root, "node_modules/.bin/ark"));
    stage(d, "No ark to run.");
    const commit = runGit(d.repo, ["commit", "-m", "docs: note"], { env: foreign.env });
    expect(commit.status).toBe(1);
    expect(commit.stderr).toContain(
      "ark hooks: 'ark' is registered for pre-commit but not installed; install it or run 'ark hooks uninstall'",
    );
    // The pinned version was asked of npx, and only that.
    expect(await foreign.npxCalls()).toEqual([
      `-y -p @nikovirtala/ark@${ARK_VERSION} -c command -v ark`,
    ]);
    expect(foreign.ran()).toBe(false);
  });

  it("run the pinned ark that npx resolves, not the foreign one on the PATH", async () => {
    const d = await dual();
    const foreign = await foreignArk(d.repo, { npx: "pinned" });
    expect((await ark(d.repo, ["hooks", "install"])).code).toBe(0);
    await rm(join(d.repo.root, "node_modules/.bin/ark"));
    stage(d, "Through npx.");
    const commit = runGit(d.repo, ["commit", "-m", "docs: note"], { env: foreign.env });
    expect(commit.status, commit.stderr).toBe(0);
    expect(await foreign.pinnedRuns()).toEqual([
      "pinned ark hooks run pre-commit",
      expect.stringMatching(/^pinned ark hooks trailers .*COMMIT_EDITMSG$/),
    ]);
    expect((await foreign.npxCalls())[0]).toBe(
      `-y -p @nikovirtala/ark@${ARK_VERSION} -c command -v ark`,
    );
    expect(foreign.ran()).toBe(false);
  });

  it("stay ark's, with commitlint, through ark's install, a 0.12.0 install and ark's install again", async () => {
    const d = await dual();
    const foreign = await foreignArk(d.repo);
    const lint = join(d.repo.root, "node_modules/.bin/commitlint");
    await writeFile(
      lint,
      `#!/bin/sh\necho "$@" >> "${join(d.repo.git.gitDir, "commitlint-ran")}"\n`,
    );
    await chmod(lint, 0o755);
    const lints = async () =>
      (await readFile(join(d.repo.git.gitDir, "commitlint-ran"), "utf8").catch(() => ""))
        .split("\n")
        .filter(Boolean).length;
    const hooks = join(d.repo.git.gitDir, "hooks");
    // A clone that has adr and commitlint registered, as an old session left it.
    await legacyInstallHooks(hooks, { tool: "adr", commands: EVERY, version: "0.12.0" });
    await installHooks(d.repo.git, {
      tool: "commitlint",
      commands: { "commit-msg": ["--edit", "{args}"] },
    });
    const commit = (text: string) => {
      stage(d, text);
      const r = runGit(d.repo, ["commit", "-m", "docs: note"], { env: foreign.env });
      expect(r.status, r.stderr).toBe(0);
    };

    // (a) ark hooks install: ark and commitlint.
    expect((await ark(d.repo, ["hooks", "install"])).code).toBe(0);
    const ARK_STATE = [
      "pre-commit:ark",
      "commit-msg:ark",
      "commit-msg:commitlint",
      "pre-push:ark",
      "post-merge:ark",
    ];
    expect(await registered(d.repo)).toEqual(ARK_STATE);
    commit("Step a.");
    expect(await message(d.repo)).toContain("ADR-Event: noted");
    expect(await lints()).toBe(1);
    const afterArk = await Promise.all(HOOKS.map((h) => shim(d.repo, h)));

    // (b) 0.12.0's adr hooks install: commitlint kept, no ark_run of ark, the hooks still pass.
    await legacyInstallHooks(hooks, { tool: "adr", commands: EVERY, version: "0.12.0" });
    const legacy = (await Promise.all(HOOKS.map((h) => shim(d.repo, h)))).join("\n");
    expect(legacy).not.toMatch(/ark_run 'ark'/);
    expect(await registered(d.repo)).toEqual([
      "pre-commit:adr",
      "commit-msg:adr",
      "commit-msg:commitlint",
      "pre-push:adr",
      "post-merge:adr",
    ]);
    commit("Step b.");
    expect(await lints()).toBe(2);

    // (c) ark hooks install again: the shims of (a), byte for byte.
    expect((await ark(d.repo, ["hooks", "install"])).code).toBe(0);
    expect(await registered(d.repo)).toEqual(ARK_STATE);
    expect(await Promise.all(HOOKS.map((h) => shim(d.repo, h)))).toEqual(afterArk);
    commit("Step c.");
    expect(await lints()).toBe(3);
    expect(foreign.ran()).toBe(false);
  });
});
