// The comparison itself, on the real tools: a copy of the candidate's build with one change on
// purpose shows a difference, naming the command. Each change is one that the comparison once missed, or a path
// that only a case added for it reaches. Each change replaces a text of the built code; when the
// code changes or moves (ark-package/3.2 to 3.4), build-copy.mjs names the text it can't find, and
// that text, here, is what to change.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { installBaseline } from "./baseline.mjs";
import { copyBuild, copyInstall } from "./build-copy.mjs";
import { CASES } from "./cases.mjs";
import { hermeticEnv } from "./env.mjs";
import { describeFailure } from "./report.mjs";
import { prepareRepos } from "./repos.mjs";
import { planCases, runAll } from "./run.mjs";
import { candidateSide, resolveSides, WORKSPACE_ROOT } from "./sides.mjs";

const execFileP = promisify(execFile);

const REPOS = ["fixture", "fixture-index-committed", "fixture-source-unfetched", "empty"];
/** `${expression}` as the built code spells it, written so that it isn't a template placeholder here. */
const interp = (expression) => `\${${expression}}`;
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

describe("the repository it is run from", () => {
  it("is left as it was", async () => {
    const state = async () => {
      const git = (...args) =>
        execFileP("git", args, { cwd: WORKSPACE_ROOT }).then((r) => r.stdout);
      return [
        await git("status", "--porcelain=v1"),
        await git("for-each-ref"),
        await git("stash", "list"),
        await git("config", "--local", "--list"),
      ];
    };
    const before = await state();
    const ark = await prepareRepos({ baseline, root: join(work, "ark-bases"), names: ["ark"] });
    assert.equal(
      ark.get("ark").meta["issue.open.n"] !== undefined,
      true,
      "ark's issues have numbers",
    );
    const { runs } = planCases(
      [
        { tool: "issues", command: "list", args: ["list", "--all"], repos: ["ark"] },
        {
          tool: "adr",
          command: "note",
          args: ["note", "{decision.accepted}", "A note."],
          repos: ["ark"],
        },
        { tool: "issues", command: "hooks", args: ["hooks", "install"], repos: ["ark"] },
        { tool: "adr", command: "doctor", args: ["doctor", "--fix-clone"], repos: ["ark"] },
      ],
      ark,
    );
    assert.equal(runs.length, 8);
    const { results } = await runAll({
      runs,
      sides: { baseline, candidate: { ...baseline, name: "again" }, allowed: [] },
      workRoot: join(work, "ark-runs"),
    });
    assert.deepEqual(results.filter((r) => !r.equal).map(describeFailure), []);
    assert.deepEqual(await state(), before);
  });
});

describe("ark, checked out as CI checks out a pull request", () => {
  it("has numbers, from origin/main, also when the pull request opens an issue", async () => {
    const clone = join(work, "pr-checkout");
    const git = (...args) => execFileP("git", args, { cwd: clone });
    await execFileP("git", ["clone", "-q", "--no-hardlinks", WORKSPACE_ROOT, clone]);
    // What actions/checkout leaves: origin/main, no local main, a detached HEAD.
    const main = (
      await execFileP("git", ["rev-parse", "--verify", "-q", "refs/heads/main"], {
        cwd: WORKSPACE_ROOT,
      }).catch(() =>
        execFileP("git", ["rev-parse", "--verify", "-q", "refs/remotes/origin/main"], {
          cwd: WORKSPACE_ROOT,
        }),
      )
    ).stdout.trim();
    await git("update-ref", "refs/remotes/origin/main", main);
    await git("checkout", "-q", "--detach");
    await git("branch", "-D", "main").catch(() => {});
    await assert.rejects(git("rev-parse", "--verify", "-q", "refs/heads/main"));
    // The pull request's own issue, the newest open one. It has no number before it is on main.
    const [command, ...lead] = baseline.commands.issues;
    const section = ["--section", "goal=Do it.", "--section", "done=It is done."];
    await execFileP(command, [...lead, "new", "Opened here", ...section, "--commit"], {
      cwd: clone,
      env: hermeticEnv(join(work, "pr-home")),
    });
    const ark = await prepareRepos({
      baseline,
      root: join(work, "pr-bases"),
      names: ["ark"],
      workspace: clone,
    });
    assert.notEqual(ark.get("ark").meta["issue.open.n"], undefined);
  });
});

describe("a change in the candidate's build is found", () => {
  let unchanged;
  before(async () => {
    unchanged = await (await copyBuild(join(work, "build"))).side("unchanged build");
  });

  const only = (tool, args, repo = "fixture", o = {}) => [
    { tool, command: args[0], args, repos: [repo], ...o },
  ];

  async function mutated(change, selected) {
    const build = await copyBuild(join(work, `mutated-${Math.random().toString(36).slice(2)}`));
    await change(build);
    const results = await run(
      { baseline: unchanged, candidate: await build.side("changed build") },
      selected,
    );
    const failed = results.filter((r) => !r.equal);
    assert.ok(failed.length > 0, "the comparison didn't fail");
    return failed.map(describeFailure).join("\n");
  }

  it("a copy that is not changed shows no difference", async () => {
    const results = await run(
      {
        baseline: unchanged,
        candidate: await (await copyBuild(join(work, "same"))).side("same build"),
      },
      only("adr", ["show", "zzzzzzzz"]),
    );
    assert.deepEqual(results.filter((r) => !r.equal).map(describeFailure), []);
  });

  it("runs `node dist/ark.js adr` and `node dist/ark.js issues` via ark, and the binaries directly", async () => {
    const ark = (root, folder) => join(root, folder, "dist", "ark.js");
    const root = await candidateSide({ via: "ark" });
    assert.deepEqual(root.commands, {
      adr: [process.execPath, ark(WORKSPACE_ROOT, "packages/ark"), "adr"],
      issues: [process.execPath, ark(WORKSPACE_ROOT, "packages/ark"), "issues"],
    });
    const direct = await candidateSide();
    assert.deepEqual(direct.commands.adr, [
      process.execPath,
      join(WORKSPACE_ROOT, "packages/ark/dist/cli.js"),
    ]);
    assert.deepEqual(direct.commands.issues, [
      process.execPath,
      join(WORKSPACE_ROOT, "packages/ark/dist/issues-cli.js"),
    ]);
    const build = await copyBuild(join(work, "commands-ark"));
    const scope = join(build.dir, "node_modules", "@nikovirtala", "ark", "dist");
    assert.deepEqual((await build.side("copy via ark", { via: "ark" })).commands, {
      adr: [process.execPath, join(scope, "ark.js"), "adr"],
      issues: [process.execPath, join(scope, "ark.js"), "issues"],
    });
    assert.deepEqual((await build.side("copy")).commands.adr, [
      process.execPath,
      join(scope, "cli.js"),
    ]);
    await assert.rejects(build.side("copy", { via: "bogus" }), /via must be one of direct, ark/);
  });

  it("a copy run as `ark adr` and `ark issues` shows no difference", async () => {
    const build = await copyBuild(join(work, "same-ark"));
    const results = await run(
      { baseline: unchanged, candidate: await build.side("same build via ark", { via: "ark" }) },
      [...only("adr", ["show", "zzzzzzzz"]), ...only("issues", ["show", "zzzzzzzz"])],
    );
    assert.deepEqual(results.filter((r) => !r.equal).map(describeFailure), []);
  });

  it("a change in adr's code is found when it runs as `ark adr`, and not in issues' commands", async () => {
    const build = await copyBuild(join(work, "mutated-ark"));
    await build.change(
      "adr",
      `unknown decision ${interp("input.trim()")}`,
      `unknown decisions ${interp("input.trim()")}`,
    );
    const results = await run(
      { baseline: unchanged, candidate: await build.side("changed via ark", { via: "ark" }) },
      [...only("adr", ["show", "zzzzzzzz"]), ...only("issues", ["show", "zzzzzzzz"])],
    );
    const failed = results
      .filter((r) => !r.equal)
      .map(describeFailure)
      .join("\n");
    assert.match(failed, /command: adr show zzzzzzzz/);
    assert.doesNotMatch(failed, /command: issues show/);
  });

  it("one word of one message", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "adr",
          `unknown decision ${interp("input.trim()")}`,
          `unknown decisions ${interp("input.trim()")}`,
        ),
      only("adr", ["show", "zzzzzzzz"]),
    );
    assert.match(report, /repository: fixture {2}command: adr show zzzzzzzz/);
    assert.match(report, /^-.*unknown decision zzzzzzzz$/m);
    assert.match(report, /^\+.*unknown decisions zzzzzzzz$/m);
    // The report says what to add to allowed.mjs, should a design ask for the change.
    assert.match(report, /^ {2}part: "stderr",$/m);
    assert.match(report, /^ {2}baseline: "adr: error: unknown decision zzzzzzzz",$/m);
    assert.match(report, /^ {2}candidate: "adr: error: unknown decisions zzzzzzzz",$/m);
  });

  it("one exit code", async () => {
    const report = await mutated(
      (b) => b.change("ledger", "\t\treturn 2;\n\t};", "\t\treturn 3;\n\t};"),
      only("issues", ["show", "zzzzzzzz"]),
    );
    assert.match(report, /command: issues show zzzzzzzz/);
    assert.match(report, /^-exit 2$/m);
    assert.match(report, /^\+exit 3$/m);
  });

  it("one written field", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "issues",
          "data: { text: input.text }",
          `data: { text: \`${interp("input.text")}!\` }`,
        ),
      only("issues", ["comment", "{fx.issue.leaf}", "Looking into it."]),
    );
    assert.match(report, /command: issues comment [0-9a-z]{8} "Looking into it\."/);
    assert.match(report, /^-\|? *text: Looking into it\.$/m);
    assert.match(report, /^\+\|? *text: .*Looking into it\.!/m);
  });

  it("one link target", async () => {
    // The link is written to another issue than the one asked for.
    const report = await mutated(
      (b) =>
        b.change(
          "issues",
          "data: {\n\t\t\t\tto,\n\t\t\t\trel\n\t\t\t}",
          "data: {\n\t\t\t\tto: [...read.projection.views.values()].find((v) => v.id !== id && v.id !== to && v.state === 'open').id,\n\t\t\t\trel\n\t\t\t}",
        ),
      only("issues", ["link", "{fx.issue.c1}", "{fx.issue.leaf}"]),
    );
    assert.match(report, /command: issues link /);
    const was = report.match(/^-\|? *to: ([0-9a-z]{8})$/m)?.[1];
    const now = report.match(/^\+\|? *to: ([0-9a-z]{8})$/m)?.[1];
    assert.ok(was !== undefined && now !== undefined && was !== now, report);
  });

  // Point 1 of the review: a hash printed longer than before.
  it("a commit hash of 12 characters where 7 were printed", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "issues",
          "const short = (sha) => sha.slice(0, 7);",
          "const short = (sha) => sha.slice(0, 12);",
        ),
      only("issues", ["comment", "{fx.issue.leaf}", "Hi."]),
    );
    assert.match(report, /^-\| {3}committed <commit1:7>$/m);
    assert.match(report, /^\+\| {3}committed <commit1:12>$/m);
  });

  // Point 2: times that are fresh and wrong.
  it("an event's `at` an hour late", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "ledger",
          `\`${interp("date.toISOString().slice(0, 19)")}Z\``,
          `\`${interp("new Date(date.getTime() + 3600000).toISOString().slice(0, 19)")}Z\``,
        ),
      only("issues", ["comment", "{fx.issue.leaf}", "Hi."]),
    );
    assert.match(report, /^\+\| at: 20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/m);
    assert.match(report, /^\+ {2}event times disagree/m);
  });

  it("a `fetchedAt` that lost its milliseconds", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "ledger",
          "fetchedAt: (/* @__PURE__ */ new Date()).toISOString()",
          'fetchedAt: (/* @__PURE__ */ new Date()).toISOString().replace(/\\.\\d+Z$/, "Z")',
        ),
      only("issues", ["sources", "fetch"], "fixture-source-unfetched"),
    );
    assert.match(report, /^-.*"fetchedAt": "<time:3:Z>"/m);
    assert.match(report, /^\+.*"fetchedAt": "<time:0:Z>"/m);
  });

  // Point 10: what a command leaves behind beside the files of the repository.
  it("a file left in the temporary directory", async () => {
    const report = await mutated(
      (b) =>
        b.inject(
          "issues",
          'import { writeFileSync as __w } from "node:fs"; import { tmpdir as __t } from "node:os"; __w(__t() + "/parity-leftover", "x");',
        ),
      only("issues", ["list"]),
    );
    assert.match(report, /^\+A 0644 tmp\/parity-leftover$/m);
  });

  it("the mode of a directory", async () => {
    const report = await mutated(
      (b) =>
        b.inject(
          "issues",
          'import { chmodSync as __c } from "node:fs"; try { __c(".git/hooks", 0o700); } catch {}',
        ),
      only("issues", ["list"]),
    );
    assert.match(report, /^\+M 0700 repo\/\.git\/hooks$/m);
  });

  it("the skip-worktree flag", async () => {
    const report = await mutated(
      (b) =>
        b.inject(
          "issues",
          'import { execFileSync as __x } from "node:child_process"; try { __x("git", ["update-index", "--skip-worktree", "README.md"]); } catch {}',
        ),
      only("issues", ["list"]),
    );
    assert.match(report, /^\+S README\.md$/m);
  });

  it("the date of a commit", async () => {
    const report = await mutated(
      (b) => b.inject("issues", 'process.env.GIT_COMMITTER_DATE = "2030-01-01T00:00:00Z";'),
      only("issues", ["comment", "{fx.issue.leaf}", "Hi."]),
    );
    assert.match(report, /^\+committer: .* 2030-01-01T00:00:00Z$/m);
  });

  // Point 6: paths that only the cases added for them reach.
  it("the merge driver's result, in a real merge", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "ledger",
          "await writeFile(resolve(o.cwd, args.current), r.text);",
          'await writeFile(resolve(o.cwd, args.current), r.text + "\\n");',
        ),
      listed("merge a -m merge a", "fixture-index-committed").filter(
        (c) => c.tool === "issues" && c.steps.length > 6,
      ),
    );
    assert.match(
      report,
      /command: .*issues init --setup --commit ; issues hooks install ; .*git merge a/,
    );
  });

  it("the merge driver's result, in a real rebase", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "ledger",
          "await writeFile(resolve(o.cwd, args.current), r.text);",
          'await writeFile(resolve(o.cwd, args.current), r.text + "\\n");',
        ),
      listed("rebase a", "fixture-index-committed").filter((c) => c.tool === "adr"),
    );
    assert.match(
      report,
      /command: .*adr init --setup --commit ; adr hooks install ; .*git rebase a/,
    );
  });

  it("the note on closing words in a commit message", async () => {
    const report = await mutated(
      (b) =>
        b.change(
          "issues",
          "issues don't close from commit messages",
          "issues never close from commit messages",
          { every: true },
        ),
      listed("hooks trailers MSG").filter((c) => c.tool === "issues" && c.steps.length === 2),
    );
    assert.match(report, /^\+.*issues never close from commit messages/m);
  });

  it("the refusal of --ref on a write", async () => {
    const report = await mutated(
      (b) => b.change("ledger", "does not take --ref; it works", "doesn't take --ref; it works"),
      listed("--ref {commit.mid} close"),
    );
    assert.match(report, /command: issues --ref [0-9a-f]{40} close/);
  });

  it("the refusal of a section given twice", async () => {
    const report = await mutated(
      (b) => b.change("issues", "is given twice", "is given two times"),
      listed("--section goal=Do it twice."),
    );
    assert.match(report, /^\+.*--section goal is given two times/m);
  });
  // The third review: commands on several targets, globs, labels or relations, broken on all
  // but the first.
  const BUILT = {
    // Each: [package, text in the built code, its replacement]. The texts are in BUILT_TEXTS
    // below, where a move of the code shows first.
    acceptFirstOnly: [
      "adr",
      "for (const target of view.declared_supersedes) {",
      "for (const target of view.declared_supersedes.slice(0, 1)) {",
    ],
    copyFirstGlob: [
      "adr",
      "for (const g of extra) globs.add(g);",
      "for (const g of extra.slice(0, 1)) globs.add(g);",
    ],
    unlinkFirst: [
      "issues",
      "if (candidates.length > 1) throw",
      "if (candidates.length > 99) throw",
    ],
    unlinkNoImplements: [
      "issues",
      'for (const r of rel === null ? ["depends-on", "implements"] : [rel])',
      'for (const r of rel === null ? ["depends-on"] : [rel])',
    ],
    readyFirstLabel: [
      "issues",
      "return ranks.length === 0 ? priority.length : Math.min(...ranks);",
      "return ranks.length === 0 ? priority.length : ranks[0];",
    ],
    adrNumberAsTyped: [
      "issues",
      `\${DECISIONS.name}:${interp("resolveDecision(read, r.id)")}`,
      `\${DECISIONS.name}:${interp("r.id")}`,
    ],
    noEffective: [
      "issues",
      'state === "superseded" && standIn !== null',
      'state === "superseded!" && standIn !== null',
    ],
    deprecatedInForce: [
      "issues",
      'if (rel === "implements" && state !== "accepted") {',
      'if (rel === "implements" && state !== "accepted" && state !== "deprecated") {',
    ],
    shortCycle: [
      "adr",
      "if (by === id || target.chain.includes(id)) {",
      "if (by === id || target.chain.slice(0, 2).includes(id)) {",
    ],
  };
  const breaking = (key) => (b) => b.change(...BUILT[key]);

  it("adr accept that supersedes only the first of two", async () => {
    const report = await mutated(
      breaking("acceptFirstOnly"),
      only("adr", ["accept", "{fx.decision.merger}"]),
    );
    assert.match(report, /command: adr accept [0-9a-z]{8}/);
    // Which of the two is first goes by their ids, which are random; the other one is missing.
    assert.match(report, /^-\| Superseded ADR-\d+ \([0-9a-z]{8}\): Use pair [AB]$/m);
  });

  it("adr accept --copy-scope that copies only the first of two globs", async () => {
    const report = await mutated(
      breaking("copyFirstGlob"),
      only("adr", ["accept", "{fx.decision.merger}", "--copy-scope"]),
    );
    assert.match(
      report,
      /^-\| Copied scope from .*: lib\/\*\*, scripts\/\*\.sh, src\/app\.ts, src\/util\.ts$/m,
    );
  });

  it("unlink that takes the first of several relations without --rel", async () => {
    const report = await mutated(
      breaking("unlinkFirst"),
      only("issues", ["unlink", "{fx.issue.related}", "{fx.issue.c1}"]),
    );
    assert.match(
      report,
      /^-\| issues: error: \?\d+ has several relations to [0-9a-z]{8} \(depends-on, relates-to\); give --rel$/m,
    );
  });

  it("unlink of an implements link without --rel", async () => {
    const report = await mutated(
      breaking("unlinkNoImplements"),
      only("issues", ["unlink", "{fx.issue.related}", "{fx.decision.base.n}"]),
    );
    assert.match(report, /command: issues unlink [0-9a-z]{8} 1/);
    assert.match(report, /^-\| unlinked \?\d+: Many relations$/m);
  });

  it("ready that ranks an issue by its first priority label", async () => {
    // "Two priorities" holds area:ui and type:feature (listed sorted): its first label is the one
    // that ranks lowest here.
    const order = 'priority = ["type:feature", "type:bug", "area:ui"]';
    const selected = CASES.filter(
      (c) => c.command === "ready" && (c.steps ?? []).some((s) => s.to?.includes(order)),
    ).map((c) => ({ ...c, repos: ["fixture"] }));
    assert.equal(selected.length, 1);
    const report = await mutated(breaking("readyFirstLabel"), selected);
    assert.match(report, /^-\| \?\d+ +open +Two priorities {2}\[area:ui, type:feature\]$/m);
  });

  it("link adr:<number> --rel implements that keeps the number as typed", async () => {
    const report = await mutated(
      breaking("adrNumberAsTyped"),
      only("issues", ["link", "{fx.issue.c1}", "adr:{fx.decision.base.n}", "--rel", "implements"]),
    );
    assert.match(report, /^-\| linked \?\d+: Write the notes$/m);
    assert.match(report, /^\+\| not linked \?\d+: Write the notes$/m);
  });

  it("the implements-unaccepted warning without the decision in force, for one that is superseded", async () => {
    const report = await mutated(breaking("noEffective"), only("issues", ["verify"]));
    assert.match(
      report,
      /^-.*which is superseded; the decision in force is adr:[0-9a-z]{8} \[issue\/implements-unaccepted\]/m,
    );
  });

  it("no implements-unaccepted warning for a decision that is deprecated", async () => {
    const report = await mutated(breaking("deprecatedInForce"), only("issues", ["verify"]));
    assert.match(report, /^-.*which is deprecated \[issue\/implements-unaccepted\]/m);
  });

  it("adr supersede that misses a cycle through a chain", async () => {
    const report = await mutated(
      breaking("shortCycle"),
      only("adr", ["supersede", "{fx.decision.v3}", "--by", "{fx.decision.v1}"]),
    );
    assert.match(
      report,
      /^-.*supersession cycle: [0-9a-z]{8} → [0-9a-z]{8} → [0-9a-z]{8} → [0-9a-z]{8}/m,
    );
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
    const two = await run(
      {
        baseline,
        candidate: await other.side("0.12.1 with zeros"),
      },
      cases,
    );
    assert.ok(two.every((r) => !r.equal));
    assert.match(two.map(describeFailure).join("\n"), /^\+.*"hash": "<setup hash wrong for /m);
  });
});
