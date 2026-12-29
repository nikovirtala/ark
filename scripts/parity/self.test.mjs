// The baseline against a version bump of itself shows no difference; a setup lock that is wrong is
// found, with one version and two. The baseline against itself, case by case: self-shapes-*.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { installBaseline } from "./baseline.mjs";
import { copyBuild, copyInstall } from "./build-copy.mjs";
import { CASES } from "./cases.mjs";
import { describeFailure } from "./report.mjs";
import { prepareRepos } from "./repos.mjs";
import { planCases, runAll } from "./run.mjs";
import { resolveSides } from "./sides.mjs";

const REPOS = ["fixture", "fixture-index-committed", "fixture-source-unfetched", "empty"];
/** `${expression}` as the built code spells it, written so that it isn't a template placeholder here. */
let work;
let baseline;
let bases;

before(async () => {
  work = await mkdtemp(join(tmpdir(), "ark-parity-test-"));
  ({ baseline } = await resolveSides({ self: true }));
  bases = await prepareRepos({ baseline, root: join(work, "bases"), names: REPOS });
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

/** Runs the cases on the prepared repositories, and returns the results. */
async function run(sides, selected) {
  const { runs } = planCases(selected, bases);
  assert.ok(runs.length > 0, "no run");
  const { results } = await runAll({
    runs,
    sides: { ...sides, allowed: [] },
    workRoot: join(work, "runs"),
  });
  return results;
}

/** The cases of CASES whose command line contains `text`, on `repo`. */
const listed = (text, repo = "fixture") =>
  CASES.filter(
    (c) =>
      (c.repos ?? ["fixture"]).includes(repo) &&
      `${c.tool} ${(c.steps ?? [c]).map((s) => (s.args ?? []).join(" ")).join(" ; ")}`.includes(
        text,
      ),
  ).map((c) => ({ ...c, repos: [repo] }));

describe("the baseline against itself", () => {
  it("shows no difference after a version bump, in every case of hooks, init and doctor", async () => {
    // What `changeset version` does to a release: adr and issues 0.12.1, ledger 0.21.2. Each side's
    // setup steps run with its own version, so a repository set up by 0.12.1 holds 0.12.1; the
    // tool prints and writes its version about itself, and the logs (an issue titled "Ship 0.12.0
    // to everyone", the pins already in ark) keep saying 0.12.0.
    const build = await copyInstall((await installBaseline()).dir, join(work, "bumped"));
    await build.setVersion("adr", "0.12.1");
    await build.setVersion("issues", "0.12.1");
    await build.setVersion("ledger", "0.21.2");
    const bumped = await build.side("0.12.1");
    assert.deepEqual(bumped.versions, { adr: "0.12.1", issues: "0.12.1", ledger: "0.21.2" });
    const setup = CASES.filter(
      (c) =>
        ["hooks", "init", "doctor"].includes(c.command) ||
        (c.before ?? []).length > 0 ||
        (c.steps ?? []).some((s) => ["hooks", "init", "doctor"].includes(s.args?.[0])),
    )
      .filter((c) => (c.repos ?? ["fixture"]).some((r) => REPOS.includes(r)))
      .map((c) => ({ ...c, repos: (c.repos ?? ["fixture"]).filter((r) => REPOS.includes(r)) }));
    const selected = [
      ...setup,
      ...listed("--version"),
      ...listed("comment {fx.issue.versioned}"),
      {
        tool: "issues",
        command: "show",
        args: ["show", "{fx.issue.versioned}"],
        repos: ["fixture"],
      },
      { tool: "issues", command: "search", args: ["search", "0.12.0"], repos: ["fixture"] },
    ];
    const results = await run({ baseline, candidate: bumped }, selected);
    assert.ok(results.length > 300, `only ${results.length} runs`);
    assert.ok(selected.some((c) => (c.before ?? []).length > 0 && c.command === "hooks"));
    assert.deepEqual(results.filter((r) => !r.equal).map(describeFailure), []);
    const ark = await prepareRepos({ baseline, root: join(work, "ark-bumped"), names: ["ark"] });
    const { runs } = planCases(
      [
        { tool: "issues", command: "list", args: ["list", "--all"], repos: ["ark"] },
        { tool: "adr", command: "doctor", args: ["doctor"], repos: ["ark"] },
        { tool: "issues", command: "hooks", args: ["hooks", "install"], repos: ["ark"] },
      ],
      ark,
    );
    const onArk = await runAll({
      runs,
      sides: { baseline, candidate: bumped, allowed: [] },
      workRoot: join(work, "runs"),
    });
    assert.deepEqual(onArk.results.filter((r) => !r.equal).map(describeFailure), []);
  });

  it("finds issues that prints adr's version as its own, when the two differ", async () => {
    const build = await copyInstall((await installBaseline()).dir, join(work, "crossed"));
    await build.setVersion("adr", "0.13.0");
    await build.setVersion("issues", "0.12.1");
    await build.change(
      "issues",
      'createRequire(import.meta.url)("../package.json")',
      'createRequire(import.meta.url)("../../adr/package.json")',
    );
    const results = await run({ baseline, candidate: await build.side("crossed") }, [
      { tool: "issues", command: "help", args: ["--version"], repos: ["fixture"], json: false },
    ]);
    const report = results.map(describeFailure).join("\n");
    assert.ok(
      results.every((r) => !r.equal),
      report,
    );
    assert.match(report, /^-\| <version of issues>$/m);
    assert.match(report, /^\+\| 0\.13\.0$/m);
  });

  it("finds a setup lock of 64 zeros, with one version and with two", async () => {
    const zeros = async (dir, from) => {
      const build = from === undefined ? await copyBuild(dir) : await copyInstall(from, dir);
      await build.change(
        "ledger",
        "nextLock[piece.id] = { hash: targetHash };",
        `nextLock[piece.id] = { hash: "${"0".repeat(64)}" };`,
        { every: true },
      );
      return build;
    };
    const cases = [{ tool: "adr", command: "init", args: ["init", "--setup"], repos: ["empty"] }];
    const same = await (await zeros(join(work, "zeros-same"))).side("zeros");
    const unchanged = await (await copyBuild(join(work, "zeros-base"))).side("unchanged");
    const one = await run({ baseline: unchanged, candidate: same }, cases);
    assert.ok(one.every((r) => !r.equal));
    assert.match(one.map(describeFailure).join("\n"), /^\+.*"hash": "<setup hash wrong for /m);
    const other = await zeros(join(work, "zeros-bumped"), (await installBaseline()).dir);
    await other.setVersion("adr", "0.12.1");
    const two = await run({ baseline, candidate: await other.side("0.12.1 with zeros") }, cases);
    assert.ok(two.every((r) => !r.equal));
    assert.match(two.map(describeFailure).join("\n"), /^\+.*"hash": "<setup hash wrong for /m);
  });
});
