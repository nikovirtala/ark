import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import { identifyMerge, labelsOf, type MergeLabels } from "./merge-sides.js";

const NONE: MergeLabels = { base: null, ours: null, theirs: null };

/** main: base ← main1; topic: base ← t1 ← t2. HEAD is on main. */
async function fixture() {
  const repo = await createTempRepo({ files: { "a.txt": "a\n" } });
  const base = (await repo.git.resolveCommit("HEAD")) as string;
  await repo.checkout("topic", { create: true });
  await repo.write("t1.txt", "1\n");
  await repo.stage("t1.txt");
  const t1 = await repo.commit("topic one");
  await repo.write("t2.txt", "2\n");
  await repo.stage("t2.txt");
  const t2 = await repo.commit("topic two");
  await repo.checkout("main");
  await repo.write("m1.txt", "m\n");
  await repo.stage("m1.txt");
  const m1 = await repo.commit("main one");
  return { repo, base, t1, t2, m1 };
}

const state = async (repo: TempRepo, path: string, text = "") => {
  const file = join(repo.git.gitDir, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
};

const identify = (repo: TempRepo, o: { env?: NodeJS.ProcessEnv; labels?: MergeLabels } = {}) =>
  identifyMerge(repo.git, { env: o.env ?? {}, labels: o.labels ?? NONE });

const reason = (r: Awaited<ReturnType<typeof identify>>) =>
  r.identified ? "identified" : r.reason;

let repos: TempRepo[] = [];
afterEach(async () => {
  await Promise.all(repos.map((r) => r.dispose()));
  repos = [];
});
async function open() {
  const f = await fixture();
  repos.push(f.repo);
  return f;
}

describe("labelsOf", () => {
  it("reads the placeholders git before 2.44 passes as unknown", () => {
    expect(labelsOf({ S: "%S", X: "%X", Y: "%Y" })).toEqual(NONE);
    expect(labelsOf({ S: "", X: "HEAD", Y: "topic" })).toEqual({
      base: null,
      ours: "HEAD",
      theirs: "topic",
    });
  });
});

describe("identifyMerge: a rebase", () => {
  it("takes the commit of the last step in rebase-merge/done, and its parent as the base", async () => {
    const { repo, base, t1, m1 } = await open();
    await state(repo, "rebase-merge/done", `pick ${t1} topic one\n`);
    expect(await identify(repo)).toEqual({
      identified: true,
      operation: "rebase",
      ours: m1,
      theirs: t1,
      base,
    });
  });

  it("follows the last step of several, and an abbreviated oid after a # comment or without one", async () => {
    const { repo, t1, t2 } = await open();
    await state(
      repo,
      "rebase-merge/done",
      `pick ${t1} # topic one\nreword ${t2.slice(0, 8)} # topic two\n`,
    );
    const r = await identify(repo);
    expect(r).toMatchObject({ identified: true, theirs: t2, base: t1 });
  });

  it("identifies git's labels as a cross-check when git passes them", async () => {
    const { repo, t1 } = await open();
    await state(repo, "rebase-merge/done", `pick ${t1} topic one\n`);
    const y = `${t1.slice(0, 7)} (topic one)`;
    const labels = { base: `parent of ${y}`, ours: "HEAD", theirs: y };
    expect((await identify(repo, { labels })).identified).toBe(true);
    for (const wrong of [
      { ...labels, ours: "main" },
      { ...labels, base: y },
      { ...labels, theirs: "topic" },
      { ...labels, theirs: `${"0".repeat(7)} (topic one)` },
      { ...labels, theirs: null },
    ]) {
      expect(reason(await identify(repo, { labels: wrong }))).toBe(
        "git's labels don't match the commit it is picking",
      );
    }
  });

  it.each([
    ["edit", "an edit step, after which a person works"],
    ["squash", "a squash step, which amends the previous commit"],
    ["fixup", "a fixup step"],
    ["exec", "an exec step"],
    ["merge", "a merge step"],
    ["drop", "a drop step"],
  ])("gives up at a %s step", async (word) => {
    const { repo, t1 } = await open();
    await state(repo, "rebase-merge/done", `${word} ${t1} topic one\n`);
    expect(reason(await identify(repo))).toMatch(/isn't a plain pick/);
  });

  it("gives up without a done file, for a commit that isn't one, and for a root or merge commit", async () => {
    const { repo, base, t1 } = await open();
    await state(repo, "rebase-merge/head-name", "refs/heads/topic\n");
    expect(reason(await identify(repo))).toMatch(/isn't a plain pick/);
    await state(repo, "rebase-merge/done", "pick 0000000 nothing\n");
    expect(reason(await identify(repo))).toMatch(/isn't one commit/);
    await state(repo, "rebase-merge/done", `pick ${base} root\n`);
    expect(reason(await identify(repo))).toMatch(/root or merge commit/);
    await repo.checkout("main");
    await repo.merge("topic", { noFf: true });
    const merge = (await repo.git.resolveCommit("HEAD")) as string;
    await state(repo, "rebase-merge/done", `pick ${merge} merge\n`);
    expect(reason(await identify(repo))).toMatch(/root or merge commit/);
    expect(t1).toBeTruthy();
  });

  it("gives up for a rebase that applies patches", async () => {
    const { repo, t1 } = await open();
    await state(repo, "rebase-apply/original-commit", `${t1}\n`);
    expect(reason(await identify(repo))).toMatch(/applying patches/);
  });
});

describe("identifyMerge: a cherry-pick", () => {
  it("takes the first step of the sequencer's todo", async () => {
    const { repo, base, t1, m1 } = await open();
    await state(repo, "sequencer/todo", `pick ${t1.slice(0, 7)} topic one\npick abcdef0 other\n`);
    expect(await identify(repo)).toEqual({
      identified: true,
      operation: "cherry-pick",
      ours: m1,
      theirs: t1,
      base,
    });
  });

  it("gives up for a revert sequence", async () => {
    const { repo, t1 } = await open();
    await state(repo, "sequencer/todo", `revert ${t1.slice(0, 7)} topic one\n`);
    expect(reason(await identify(repo))).toMatch(/isn't a cherry-pick/);
  });

  it("takes a single cherry-pick, which leaves no state, from git's labels alone", async () => {
    const { repo, base, t1, m1 } = await open();
    const y = `${t1.slice(0, 7)} (topic one)`;
    expect(
      await identify(repo, { labels: { base: `parent of ${y}`, ours: "HEAD", theirs: y } }),
    ).toEqual({ identified: true, operation: "cherry-pick", ours: m1, theirs: t1, base });
  });

  it("gives up for a single cherry-pick on a git that passes no labels", async () => {
    const { repo } = await open();
    expect(reason(await identify(repo))).toMatch(/git before 2\.44/);
  });

  it.each([
    ["a revert", (y: string) => ({ base: y, ours: "HEAD", theirs: `parent of ${y}` })],
    [
      "a stash apply",
      () => ({ base: "Stash base", ours: "Updated upstream", theirs: "Stashed changes" }),
    ],
    ["checkout -m", () => ({ base: "topic", ours: "main", theirs: "local" })],
  ])("gives up for %s", async (_name, labels) => {
    const { repo, t1 } = await open();
    const y = `${t1.slice(0, 7)} (topic one)`;
    expect(reason(await identify(repo, { labels: labels(y) }))).toMatch(
      /isn't a rebase, a merge or a cherry-pick|labels don't match/,
    );
  });
});

describe("identifyMerge: a merge", () => {
  const head = (oid: string) => ({ [`GITHEAD_${oid}`]: "topic" });

  it("takes GITHEAD_<oid> as theirs and the merge base as the base", async () => {
    const { repo, base, t2, m1 } = await open();
    expect(await identify(repo, { env: head(t2) })).toEqual({
      identified: true,
      operation: "merge",
      ours: m1,
      theirs: t2,
      base,
    });
  });

  it("checks git's labels against the merge base when git passes them", async () => {
    const { repo, base, t2 } = await open();
    const ok = { base: base.slice(0, 7), ours: "HEAD", theirs: "topic" };
    expect((await identify(repo, { env: head(t2), labels: ok })).identified).toBe(true);
    for (const wrong of [
      { ...ok, base: "1234567" },
      { ...ok, ours: "main" },
    ]) {
      expect(reason(await identify(repo, { env: head(t2), labels: wrong }))).toMatch(
        /labels don't match the merge base/,
      );
    }
  });

  it("gives up for an octopus merge", async () => {
    const { repo, t1, t2 } = await open();
    expect(reason(await identify(repo, { env: { ...head(t1), ...head(t2) } }))).toMatch(
      /several commits/,
    );
  });

  it("gives up when the sides have several merge bases (a criss-cross merge)", async () => {
    const r = await createTempRepo({ files: { "a.txt": "a\n" } });
    repos.push(r);
    await r.checkout("x", { create: true });
    await r.write("x.txt", "x\n");
    await r.stage("x.txt");
    await r.commit("x");
    await r.checkout("main");
    await r.write("y.txt", "y\n");
    await r.stage("y.txt");
    await r.commit("y");
    await r.checkout("x");
    await r.merge("main", { noFf: true });
    const xm = (await r.git.resolveCommit("HEAD")) as string;
    await r.checkout("main");
    await r.merge("x~1", { noFf: true });
    expect(reason(await identify(r, { env: head(xm) }))).toMatch(/several merge bases/);
  });

  it("gives up when git already stopped on a merge, a cherry-pick or a revert", async () => {
    const { repo, t2 } = await open();
    for (const name of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
      await state(repo, name, `${t2}\n`);
      expect(reason(await identify(repo, { env: head(t2) }))).toBe(
        `${name} exists: an operation is stopped`,
      );
      await rm(join(repo.git.gitDir, name));
    }
  });

  it("gives up when two operations seem to be in progress", async () => {
    const { repo, t1, t2 } = await open();
    await state(repo, "rebase-merge/done", `pick ${t1} topic one\n`);
    expect(reason(await identify(repo, { env: head(t2) }))).toBe(
      "more than one git operation is in progress",
    );
  });
});
