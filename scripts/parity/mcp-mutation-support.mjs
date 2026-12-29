// What the tests that change a copy of the build share: the copy that is left as it is, the
// repositories, and running the cases of the MCP servers against a copy that was changed.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyBuild } from "./build-copy.mjs";
import { CASES } from "./cases.mjs";
import { describeFailure } from "./report.mjs";
import { prepareRepos } from "./repos.mjs";
import { planCases, runAll } from "./run.mjs";
import { resolveSides } from "./sides.mjs";

/** The cases of the MCP servers: those that have a title. */
const MCP = CASES.filter((c) => c.mcp !== undefined);

/** A case with no expectation on any answer: only the comparison of the two builds is left. */
export function withoutExpectations(testCase) {
  return {
    ...testCase,
    steps: testCase.steps.map((s) =>
      s.mcp === undefined
        ? s
        : {
            ...s,
            mcp: {
              ...s.mcp,
              initializeExpect: undefined,
              requests: s.mcp.requests.map(({ expect, says, ...rest }) => rest),
            },
          },
    ),
  };
}

/**
 * A suite: a work directory, the baseline's tools (they build the fixture), the repositories
 * and a copy of the workspace build that stays as it is. `close` removes it all.
 */
export async function openSuite({ repos = ["fixture"] } = {}) {
  const work = await mkdtemp(join(tmpdir(), "ark-parity-mcp-mutation-"));
  const { baseline } = await resolveSides({ self: true });
  const bases = await prepareRepos({ baseline, root: join(work, "bases"), names: repos });
  const unchanged = await (await copyBuild(join(work, "build"))).side("unchanged build");
  let n = 0;

  /** The cases whose title contains every one of `needles` (a text or a pattern), on `repo`. */
  const pick = (needles, repo = "fixture") => {
    const found = MCP.filter((c) =>
      needles.every((x) => (typeof x === "string" ? c.mcp.title.includes(x) : x.test(c.mcp.title))),
    ).map((c) => ({ ...c, repos: [repo] }));
    assert.ok(found.length > 0, `no case has a title with ${needles.join(" and ")}`);
    return found;
  };

  /** Runs `selected` on the unchanged build and on one that `change` altered; returns the report of what differs. */
  async function mutated(change, selected, { onlyDifferences = false } = {}) {
    const build = await copyBuild(join(work, `mutated-${n++}`));
    await change(build);
    const changed = await build.side("changed build");
    const { runs } = planCases(selected, bases);
    assert.ok(runs.length > 0, "no run");
    const { results } = await runAll({
      runs,
      sides: { baseline: unchanged, candidate: changed, allowed: [] },
      workRoot: join(work, "runs"),
    });
    if (onlyDifferences) {
      const errors = results.filter((r) => r.error !== null);
      assert.deepEqual(
        errors.map((r) => String(r.error.message)),
        [],
        "a run failed instead of showing a difference",
      );
    }
    const failed = results.filter((r) => !r.equal);
    return { report: failed.map(describeFailure).join("\n"), failed, total: results.length };
  }

  /**
   * The comparison fails twice over, and names the refusal each time. First on its own: with what
   * the cases expect of each answer taken out, so that only the comparison of the two builds is
   * left, a difference shows and its report matches every pattern. Then with the expectations: the
   * run fails (a difference, or an answer other than the case expects), and names it as well.
   */
  async function found(change, needles, patterns, options = {}) {
    const selected = pick(needles, options.repo);
    const alone = await mutated(change, selected.map(withoutExpectations), {
      onlyDifferences: true,
    });
    assert.ok(alone.failed.length > 0, "the comparison alone didn't fail");
    for (const p of patterns)
      assert.match(alone.report, p, "the report of the comparison doesn't name it");
    const expecting = await mutated(change, selected);
    assert.ok(expecting.failed.length > 0, "the comparison with expectations didn't fail");
    // The first pattern of each test is the rule or the reason itself, which an expectation names.
    assert.match(expecting.report, patterns[0], "the report with expectations doesn't name it");
    return alone.report;
  }

  /** The comparison alone fails, and its report matches every pattern: for what no expectation says. */
  async function different(change, needles, patterns, options = {}) {
    const selected = pick(needles, options.repo).map(withoutExpectations);
    const { report, failed } = await mutated(change, selected, { onlyDifferences: true });
    assert.ok(failed.length > 0, "the comparison didn't fail");
    for (const p of patterns) assert.match(report, p, "the report doesn't name it");
    return report;
  }

  /** The same, on a build that wasn't changed: no difference. */
  async function same(needles) {
    const { failed } = await mutated(async () => {}, pick(needles));
    assert.deepEqual(failed.map(describeFailure), []);
  }

  return {
    pick,
    mutated,
    found,
    different,
    same,
    close: () => rm(work, { recursive: true, force: true }),
  };
}

/** Text of the built code as `String.raw` would write it, for the `\n` that a string of the source holds. */
export const raw = String.raw;
