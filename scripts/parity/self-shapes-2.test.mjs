// The baseline against itself: one case of every shape of every command, in 2 of 2 parts, shows
// no difference. `node scripts/parity/main.mjs --self` runs every case.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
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
const _listed = (text, repo = "fixture") =>
  CASES.filter(
    (c) =>
      (c.repos ?? ["fixture"]).includes(repo) &&
      `${c.tool} ${(c.steps ?? [c]).map((s) => (s.args ?? []).join(" ")).join(" ; ")}`.includes(
        text,
      ),
  ).map((c) => ({ ...c, repos: [repo] }));

describe("the baseline against itself", () => {
  it("shows no difference in one case of every shape of every command", async () => {
    // `node scripts/parity/main.mjs --self` runs all of them.
    const seen = new Set();
    const selected = CASES.filter((c) => {
      const key = `${c.tool} ${c.command} ${c.args.length} ${(c.before ?? []).length > 0} ${(c.steps ?? []).length}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return (c.repos ?? ["fixture"]).some((r) => REPOS.includes(r));
    }).map((c) => ({ ...c, repos: (c.repos ?? ["fixture"]).filter((r) => REPOS.includes(r)) }));
    const part = selected.filter((_, i) => i % 2 === 2 - 1);
    const results = await run(
      { baseline, candidate: { ...baseline, name: "baseline again" } },
      part,
    );
    assert.ok(results.length > 75, `only ${results.length} runs`);
    assert.deepEqual(results.filter((r) => !r.equal).map(describeFailure), []);
  });
});
