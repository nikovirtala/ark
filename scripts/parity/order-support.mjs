// Support for the order-*.test.mjs files. Commands that write two or more events of one subject in one second, whose order then comes out
// by the random ends of their ids. The runner runs a side again until both sides came out in one
// order, and compares everything else exactly: a change to such a command is found in every run,
// not only in the runs where the order happened to agree. Each change is tried 50 times.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyBuild } from "./build-copy.mjs";
import { prepareRepos } from "./repos.mjs";
import { plan, runAll } from "./run.mjs";
import { resolveSides } from "./sides.mjs";

export const TIMES = 50;
/** `${expression}` as the built code spells it, written so that it isn't a placeholder here. */
export const $ = (expression) => `\${${expression}}`;
const TASK = ["--section", "goal=Do it.", "--section", "done=It is done."];
export const CASES = {
  start: { tool: "issues", command: "start", args: ["start", "{fx.issue.c1}"], repos: ["fixture"] },
  newWithRelations: {
    tool: "issues",
    command: "new",
    args: [
      "new",
      "Ship it",
      ...TASK,
      "--parent",
      "{fx.issue.c1}",
      "--depends-on",
      "{fx.issue.leaf}",
      "--depends-on",
      "{fx.issue.c2}",
    ],
    repos: ["fixture"],
  },
  acceptCopyScope: {
    tool: "adr",
    command: "accept",
    args: ["accept", "{fx.decision.replacer}", "--copy-scope"],
    repos: ["fixture"],
  },
};

let work;
let bases;
let unchanged;
/** Prepares the fixture and an unchanged copy of the build; returns the case runner. */
export async function setUp() {
  work = await mkdtemp(join(tmpdir(), "ark-parity-order-"));
  const { baseline } = await resolveSides({ self: true });
  bases = await prepareRepos({ baseline, root: join(work, "bases"), names: ["fixture"] });
  unchanged = await (await copyBuild(join(work, "build"))).side("unchanged build");
}

export async function tearDown() {
  await rm(work, { recursive: true, force: true });
}

let n = 0;
/** The case `TIMES` times, in text, against a side; the results. */
export async function repeat(testCase, candidate, times = TIMES) {
  const units = Array.from({ length: times }, () => ({
    id: `order-${n++}`,
    index: 0,
    repo: "fixture",
    format: "text",
    json: false,
  }));
  const { runs } = plan(units, [testCase], bases);
  const { results } = await runAll({
    runs,
    sides: { baseline: unchanged, candidate, allowed: [] },
    workRoot: join(work, "runs"),
  });
  return results;
}

export async function changed(change) {
  const build = await copyBuild(join(work, `mutated-${n++}`));
  await change(build);
  return build.side("changed build");
}

/** The unchanged copy of the build. */
export const unchangedSide = () => unchanged;
/** A copy of the build in the work directory. */
export const copyOfBuild = (name) => copyBuild(join(work, name));

const STDERR =
  "{ const w = process.stderr.write.bind(process.stderr); process.stdout.write = (...a) => w(...a); }";
/** The changes the review made to commands that write events in one second. */
export const BREAKS = {
  "the output on stderr instead of stdout": (tool) => (b) => b.inject(tool, STDERR),
  "the words of the title reversed": () => async (b) => {
    await b.change(
      "issues",
      `else out.push(\`${$("verb")}${$("subject")}\`);`,
      `else out.push(\`${$("verb")}${$('subject.split(" ").reverse().join(" ")')}\`);`,
    );
    await b.change(
      "adr",
      `\`Accepted ${$("v.id")}: ${$("v.title")}\``,
      `\`Accepted ${$("v.id")}: ${$('v.title.split(" ").reverse().join(" ")')}\``,
    );
  },
};
