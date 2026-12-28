// Runs one case on both sides and compares. The runner knows nothing about which commands exist:
// it takes a prepared repository, a case (tool, arguments, environment) and two sides.
import { execFile } from "node:child_process";
import { mkdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { applyAllowed } from "./allowed.mjs";
import { lineDiff } from "./diff.mjs";
import { hermeticEnv } from "./env.mjs";
import { createNormaliser, readFacts } from "./normalise.mjs";
import { document, subjectsOf, textsOf } from "./observation.mjs";
import {
  allCommits,
  changedFiles,
  newCommits,
  runProcess,
  stagedChanges,
  statTree,
} from "./observe.mjs";

const execFileP = promisify(execFile);

/** An exact copy of a directory: modes, symlinks and times kept. */
export async function copyTree(from, to) {
  await mkdir(join(to, ".."), { recursive: true });
  await execFileP("cp", ["-a", from, to]);
}

/** The command line of a run, as a person would type it. */
export function commandLine(tool, args) {
  return [tool, ...args.map((a) => (/^[\w@%+=:,./?*{}-]+$/.test(a) ? a : JSON.stringify(a)))].join(
    " ",
  );
}

/**
 * Runs `tool args` of one side on its own copy of `pristine` (a directory holding `repo/` and
 * `home/`), and returns what happened, raw.
 */
async function runSide({
  side,
  tool,
  args,
  env: caseEnv,
  stdin,
  pristine,
  before,
  copy,
  baseCommits,
}) {
  const [command, ...lead] = side.commands[tool];
  const repo = join(copy, "repo");
  const env = hermeticEnv(join(copy, "home"), caseEnv);
  // A process that the system kills (a segmentation fault in node under load, seen once in 2,358
  // runs) says nothing about the tool, so it is run again on a fresh copy. If it dies again, that
  // is the result; the first death is reported as a warning.
  const crashes = [];
  let run;
  for (let attempt = 0; attempt < 2; attempt++) {
    await rm(copy, { recursive: true, force: true });
    // `cp -a` keeps sizes, modes and times, so the pristine directory's stat tree is the copy's.
    await copyTree(pristine, copy);
    run = await runProcess(command, [...lead, ...args], { cwd: repo, env, stdin });
    if (run.signal === null || run.timedOut) break;
    crashes.push(run.signal);
  }
  const gitEnv = hermeticEnv(join(copy, "home"));
  const { files, indexChanged } = await changedFiles({ dir: copy, before, pristine });
  // New commits move a ref (a file, compared above) and change the index; when neither is
  // different there is nothing new to look for, and git needn't be asked.
  const moved = indexChanged || files.some((f) => f.path.startsWith("repo/.git/"));
  return {
    ...run,
    crashes,
    commits: moved ? await newCommits(repo, gitEnv, baseCommits) : [],
    staged: moved ? await stagedChanges(repo, gitEnv) : [],
    files,
  };
}

/**
 * Applies a case's `before` commands, with the baseline, to a copy of the repository, so that both
 * sides start from the same state that those commands made.
 */
async function prepareState(base, before, baseline, workDir) {
  if (before.length === 0) return base;
  const state = join(workDir, "state");
  await copyTree(base.dir, state);
  const env = hermeticEnv(join(state, "home"));
  for (const step of before) {
    const [command, ...lead] = baseline.commands[step.tool];
    const r = await runProcess(command, [...lead, ...step.args], { cwd: join(state, "repo"), env });
    if (r.code !== 0) {
      throw new Error(`setup ${commandLine(step.tool, step.args)} failed (${r.code}): ${r.stderr}`);
    }
  }
  const repo = join(state, "repo");
  return {
    ...base,
    dir: state,
    facts: await readFacts(repo),
    commits: await allCommits(repo, env),
    stat: await statTree(state),
  };
}

/**
 * Runs one run of a case (`format` text or json) on both sides.
 * @returns {Promise<{ equal: boolean, diff: string[], allowed: number[], baseline: string, candidate: string }>}
 */
export async function compareRun({ sides, testCase, args, base, workRoot, label }) {
  const workDir = join(workRoot, label);
  await mkdir(workDir, { recursive: true });
  try {
    const start = await prepareState(base, testCase.before, sides.baseline, workDir);
    // Every run starts from the same stat tree of the pristine directory, taken once.
    if (start.stat === undefined) start.stat = await statTree(start.dir);
    const docs = {};
    const warnings = [];
    for (const key of ["baseline", "candidate"]) {
      const side = sides[key];
      const copy = join(workDir, key);
      const raw = await runSide({
        side,
        tool: testCase.tool,
        args,
        env: testCase.env,
        stdin: testCase.stdin,
        pristine: start.dir,
        before: start.stat,
        copy,
        baseCommits: start.commits,
      });
      for (const signal of raw.crashes) {
        warnings.push(
          `${side.name} was killed by ${signal} and run again: ${commandLine(testCase.tool, args)}`,
        );
      }
      const real = await realpath(copy);
      const paths = [...new Set([copy, real])]
        .sort((a, b) => b.length - a.length)
        .map((p) => [p, "<copy>"]);
      const normaliser = createNormaliser({
        facts: start.facts,
        freshCommits: raw.commits.map((c) => c.id),
        freshSubjects: [...subjectsOf(raw)].filter((s) => !start.facts.subject.has(s)),
        texts: textsOf(raw),
        paths,
        versions: side.versions,
      });
      docs[key] = document(raw, normaliser);
    }
    const applied = applyAllowed(
      sides.allowed,
      { command: `${testCase.tool} ${testCase.command}`, repo: base.name },
      docs.baseline,
      docs.candidate,
    );
    return {
      equal: applied.baseline === applied.candidate,
      diff: lineDiff(applied.baseline, applied.candidate, {
        labelA: sides.baseline.name,
        labelB: sides.candidate.name,
      }),
      allowed: applied.used,
      warnings,
      baseline: docs.baseline,
      candidate: docs.candidate,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
