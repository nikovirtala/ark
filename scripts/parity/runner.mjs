// Runs one case on both sides and compares. The runner knows nothing about which commands exist:
// it takes a prepared repository, the steps of a case and two sides.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, chmod, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { applyAllowed, suggestAllowed } from "./allowed.mjs";
import { lineDiff } from "./diff.mjs";
import { hermeticEnv } from "./env.mjs";
import { runDialogue } from "./mcp-client.mjs";
import { createNormaliser } from "./normalise.mjs";
import { render, segments, subjectsOf, textsOf } from "./observation.mjs";
import {
  allCommits,
  changedFiles,
  freshOf,
  hexWords,
  indexFlags,
  missingObjects,
  newCommits,
  resolveObjects,
  runProcess,
  stagedChanges,
  statEntry,
  statTree,
} from "./observe.mjs";
import { keptOf, resolveRefs } from "./refs.mjs";

const execFileP = promisify(execFile);

/** An exact copy of a directory: modes, symlinks and times kept. */
export async function copyTree(from, to) {
  await mkdir(join(to, ".."), { recursive: true });
  await execFileP("cp", ["-a", from, to]);
}

/** What of a run doesn't depend on the order of its events: per step, its exit and its streams' sizes. */
export function shapeOf(raw) {
  const lines = (t) =>
    t === "" ? "none" : `${t.split("\n").length - (t.endsWith("\n") ? 1 : 0)} lines`;
  return raw.steps
    .map(
      (s, i) =>
        `step ${i + 1}: ${s.signal === null ? `exit ${s.code}` : `killed by ${s.signal}`}, stdout ${lines(s.stdout)}, stderr ${lines(s.stderr)}`,
    )
    .join("; ");
}

const quote = (a) => (/^[\w@%+=:,./?*{}-]+$/.test(a) ? a : JSON.stringify(a));

/** The command line of a run, as a person would type it. */
export function commandLine(tool, args) {
  return [tool, ...args.map(quote)].join(" ");
}

/** The text of a step, for reports. */
export const labelOf = (step) => {
  if (step.write !== undefined) return `write ${step.write}`;
  if (step.remove !== undefined) return `remove ${step.remove}`;
  if (step.replace !== undefined) return `edit ${step.replace}`;
  if (step.chmod !== undefined) return `chmod ${step.mode.toString(8)} ${step.chmod}`;
  // A dialogue is one run of `<tool> mcp`; its title says which.
  if (step.mcp !== undefined) return `${commandLine(step.tool, step.args)} (${step.mcp.title})`;
  return commandLine(step.tool, step.args);
};

/** The sh script that runs `command`, with the arguments it is given. */
const scriptOf = (command) =>
  `#!/bin/sh\nexec ${command.map((c) => `'${c.replaceAll("'", "'\\''")}'`).join(" ")} "$@"\n`;

/** A side's own `adr` and `issues`, on the PATH of its runs, which is where git hooks and drivers look. */
async function writeShims(side, dir) {
  await mkdir(dir, { recursive: true });
  for (const [tool, command] of Object.entries(side.commands)) {
    const path = join(dir, tool);
    await writeFile(path, scriptOf(command));
    await chmod(path, 0o755);
  }
}

/**
 * Makes a side's own `ark` the one that the git hooks and merge drivers of a repository find. They
 * look for `ark` in the work tree's `node_modules/.bin` and never on the PATH (ARK-45), where the
 * side's `adr` and `issues` are, so the copy gets `node_modules/.bin/ark`, with `node_modules/` in
 * `.git/info/exclude` so that no `git status` or `git add -A` sees it. Both are in the stat tree
 * of the copy before the run, which is what a run's changes are measured from, so the run doesn't
 * report them. A side without `ark` (the baseline, which has none) and a directory that isn't a
 * repository are left as they are. Returns the stat tree to measure from.
 */
async function exposeArk(side, copy, before) {
  const repo = join(copy, "repo");
  if (side.ark === undefined || !existsSync(join(repo, ".git"))) return before;
  const bin = join(repo, "node_modules", ".bin", "ark");
  await mkdir(dirname(bin), { recursive: true });
  await writeFile(bin, scriptOf(side.ark));
  await chmod(bin, 0o755);
  const exclude = join(repo, ".git", "info", "exclude");
  await mkdir(dirname(exclude), { recursive: true });
  const text = await readFile(exclude, "utf8").catch(() => "");
  if (!text.split("\n").includes("node_modules/")) {
    await appendFile(exclude, `${text === "" || text.endsWith("\n") ? "" : "\n"}node_modules/\n`);
  }
  const after = new Map(before);
  for (const path of [
    join(repo, "node_modules"),
    join(repo, "node_modules", ".bin"),
    bin,
    dirname(exclude),
    exclude,
  ]) {
    after.set(relative(copy, path).split(sep).join("/"), await statEntry(path));
  }
  return after;
}

/** Fails early, with the reason, when a side can't be run at all. */
export function assertRunnable(side, tools) {
  for (const tool of tools) {
    const command = side.commands[tool];
    if (command === undefined) throw new Error(`the ${side.name} side has no command for ${tool}`);
    for (const part of command) {
      if (part.startsWith("/") && !existsSync(part)) {
        throw new Error(`the ${side.name} side's ${tool} is missing: ${part}`);
      }
    }
  }
}

/** What a side's output says when its program couldn't even start. */
const BROKEN = /Cannot find (?:module|package)|ERR_MODULE_NOT_FOUND|ERR_REQUIRE_ESM/;

/** Whether a step's arguments take a value from an earlier step. */
const hasRef = (step) => (step.args ?? []).some((a) => typeof a !== "string");

/** The step with its references in `args` and `env` resolved; a dialogue resolves its own. */
function resolveStep(step, kept) {
  return {
    ...step,
    ...(step.args === undefined ? {} : { args: resolveRefs(step.args, kept) }),
    ...(step.env === undefined ? {} : { env: resolveRefs(step.env, kept) }),
  };
}

/**
 * Runs the steps in a copy: each is a command of the side (or git) or a file to write. Returns the
 * outcome of each command step, in order.
 */
async function execSteps({ side, steps, copy, caseEnv, bin, stdin }) {
  const repo = join(copy, "repo");
  const out = [];
  // What earlier steps kept (`keep`), for the ones that take a value from them (refs.mjs).
  const kept = new Map();
  for (const given of steps) {
    const step = given.keep === undefined && !hasRef(given) ? given : resolveStep(given, kept);
    // A step's own variables sit between the case's and the side's.
    const env = hermeticEnv(
      join(copy, "home"),
      { ...caseEnv, ...step.env, ...side.env },
      { tmp: join(copy, "tmp"), bin },
    );
    if (step.write !== undefined) {
      const path = join(repo, step.write);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, step.text);
      continue;
    }
    if (step.remove !== undefined) {
      await rm(join(repo, step.remove), { recursive: true, force: true });
      continue;
    }
    if (step.chmod !== undefined) {
      await chmod(join(repo, step.chmod), step.mode);
      continue;
    }
    if (step.replace !== undefined) {
      const path = join(repo, step.replace);
      const text = await readFile(path, "utf8");
      if (!text.includes(step.from))
        throw new Error(`${step.replace} has no ${JSON.stringify(step.from)} to change`);
      await writeFile(
        path,
        text.replace(step.from, () => step.to),
      );
      continue;
    }
    const [command, ...lead] = step.tool === "git" ? ["git"] : side.commands[step.tool];
    const r =
      step.mcp === undefined
        ? await runProcess(command, [...lead, ...step.args], {
            cwd: repo,
            env,
            stdin,
            timeoutMs: side.timeoutMs,
          })
        : await runDialogue(command, [...lead, ...step.args], {
            cwd: repo,
            env,
            dialogue: given.mcp,
            timeoutMs: side.timeoutMs,
            kept,
          });
    const done = { ...r, label: labelOf(step), tool: step.tool === "git" ? undefined : step.tool };
    if (given.keep !== undefined) kept.set(given.keep, keptOf(done));
    out.push(done);
  }
  return out;
}

/**
 * Runs a side on its own copy of `pristine` (a directory holding `repo/`, `home/` and `tmp/`), and
 * returns what happened, raw.
 */
async function runSide({
  side,
  steps,
  caseEnv,
  stdin,
  pristine,
  before,
  copy,
  bin,
  baseCommits,
  baseRepo,
  since,
}) {
  await writeShims(side, bin);
  // A process that the system kills (a segmentation fault in node under load, seen once in 2,358
  // runs) says nothing about the tool, so the steps run again on a fresh copy. If it dies again,
  // that is the result; the first death is reported as a warning.
  const crashes = [];
  let ran;
  let window;
  let stat = before;
  for (let attempt = 0; attempt < 2; attempt++) {
    await rm(copy, { recursive: true, force: true });
    // `cp -a` keeps sizes, modes and times, so the pristine directory's stat tree is the copy's.
    await copyTree(pristine, copy);
    stat = await exposeArk(side, copy, before);
    const from = since ?? Date.now();
    ran = await execSteps({ side, steps, copy, caseEnv, bin, stdin });
    window = { from: from - 2000, to: Date.now() + 2000 };
    const killed = ran.find((r) => r.signal !== null && !r.timedOut);
    if (killed === undefined) break;
    crashes.push(killed.signal);
  }
  const failures = [];
  for (const r of ran) {
    // What a dialogue noticed: a server that died, never answered, printed what isn't a message.
    for (const p of r.problems ?? []) failures.push(`${r.label}: ${p}`);
    if (r.timedOut) failures.push(`${r.label} timed out`);
    else if (r.signal !== null) failures.push(`${r.label} was killed by ${r.signal}, twice`);
    else if (BROKEN.test(r.stderr))
      failures.push(`${r.label} could not start: ${r.stderr.trim().split("\n")[0]}`);
  }
  const repo = join(copy, "repo");
  const gitEnv = hermeticEnv(join(copy, "home"));
  const { files, indexChanged } = await changedFiles({ dir: copy, before: stat, pristine });
  // A directory that isn't a repository has no commits, index or objects to look at.
  const isRepo = existsSync(join(repo, ".git"));
  // New commits move a ref (a file, compared above) and change the index; when neither is
  // different there is nothing new to look for, and git needn't be asked.
  const moved = indexChanged || files.some((f) => f.path.startsWith("repo/.git/"));
  const raw = {
    copy,
    steps: ran,
    crashes,
    failures,
    window,
    commits: moved && isRepo ? await newCommits(repo, gitEnv, baseCommits) : [],
    staged: moved && isRepo ? await stagedChanges(repo, gitEnv) : [],
    indexFlags: isRepo ? await indexFlags(repo, gitEnv) : [],
    files,
  };
  // The objects that the run made: words of the texts that name an object which the repository
  // the case started from doesn't have, whether or not a ref still reaches it. That is the base
  // repository, before any `before` step, so what those steps made counts as made by the run.
  const named = isRepo ? await resolveObjects(repo, gitEnv, hexWords(textsOf(raw))) : new Map();
  const gone = isRepo
    ? await missingObjects(
        baseRepo.repo,
        baseRepo.env,
        [...named.values()].flat().map((o) => o.sha),
      )
    : new Set();
  raw.freshObjects = freshOf(named, gone);
  raw.eventOrder = eventOrder(files);
  if (side.checkSetup !== undefined) raw.setupChecks = await side.checkSetup(repo, gitEnv, raw);
  return raw;
}

/**
 * Applies a case's `before` steps to a copy of the repository with the side's own build, so that a
 * setup step pins that side's own version, as it would in a repository that side had set up.
 * What those steps make (ids, times, commits) is normalised like what the run makes.
 */
async function prepareState(base, before, side, workDir, key) {
  if (before.length === 0) return { dir: base.dir, commits: base.commits, stat: undefined };
  const state = join(workDir, `${key}-state`);
  await copyTree(base.dir, state);
  await exposeArk(side, state, new Map());
  const bin = join(workDir, `${key}-state-bin`);
  await writeShims(side, bin);
  const ran = await execSteps({ side, steps: before, copy: state, caseEnv: {}, bin, stdin: "" });
  const failed = ran.find((r) => r.code !== 0);
  if (failed !== undefined) {
    throw new Error(
      `${side.name}: setup ${failed.label} failed (${failed.code}): ${failed.stderr}`,
    );
  }
  const env = hermeticEnv(join(state, "home"));
  return {
    dir: state,
    commits: await allCommits(join(state, "repo"), env),
    stat: await statTree(state),
  };
}

/**
 * The orders in which the tools see a run's added events: the one thing that two runs of the same
 * build can do differently, since events and records made in one second sort by their random ids.
 * Three orders, each as what the events hold (id, subject and time aside, and subjects new in the
 * run as `<new>`): each subject's event files by name (what a listing of its directory shows, by the
 * end of the id), each subject's events by time and id (what the fold and `show --history` use),
 * and the records new in the run by when they were made and their ids (what a list of records
 * without numbers uses). `key` holds the orders; `sorted` the events alone, which is equal when two
 * runs wrote the same events and only the orders differ. Null when no order can differ: no subject
 * got two events and the run made fewer than two records.
 */
export function eventOrder(files) {
  const events = [];
  for (const f of files) {
    const m = /\/events\/([^/]+)\/(\d{8}T\d{6}Z)-[0-9a-z]{4}-([\w-]+)\.yaml$/.exec(f.path);
    if (f.status !== "A" || m === null) continue;
    const text = f.text ?? "";
    events.push({
      path: f.path,
      subject: m[1],
      type: m[3],
      text,
      id: /^id: (\S+)$/m.exec(text)?.[1] ?? "",
      at: /^at: (\S+)$/m.exec(text)?.[1] ?? "",
    });
  }
  const isFirst = (e) => /^(opened|proposed)$/.test(e.type);
  const fresh = new Set(events.filter(isFirst).map((e) => e.subject));
  const freshRe = fresh.size === 0 ? null : new RegExp([...fresh].join("|"), "g");
  for (const e of events) {
    const content = e.text.replace(/^(id|subject|at): .*$/gm, "");
    e.shown = `${e.type}\n${freshRe === null ? content : content.replace(freshRe, "<new>")}`;
  }
  const bySubject = new Map();
  for (const e of events) bySubject.set(e.subject, [...(bySubject.get(e.subject) ?? []), e]);
  const cmp =
    (...keys) =>
    (a, b) => {
      for (const k of keys) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
      return 0;
    };
  const lists = [...bySubject.values()].filter((l) => l.length > 1);
  const firsts = events.filter(isFirst);
  if (lists.length === 0 && firsts.length < 2) return null;
  const shownOf = (l) => l.map((e) => e.shown).join("\0");
  const perSubject = (order) => lists.map((l) => shownOf([...l].sort(order))).sort();
  const key = JSON.stringify([
    perSubject(cmp("path")),
    perSubject(cmp("at", "id")),
    shownOf([...firsts].sort(cmp("at", "subject"))),
  ]);
  return {
    key,
    sorted: events
      .map((e) => e.shown)
      .sort()
      .join("\0"),
  };
}

/** How many more runs the two sides make between them, at most, to come out in one order. */
const ORDER_ATTEMPTS = 40;

/**
 * Runs one run of a case (`steps` already carry --json when it is the json run) on both sides.
 * @returns {Promise<{ equal: boolean, diff: string[], allowed: number[], warnings: string[], baseline: string, candidate: string }>}
 */
export async function compareRun({ sides, testCase, steps, base, workRoot, label, line }) {
  const workDir = join(workRoot, label);
  await mkdir(workDir, { recursive: true });
  try {
    for (const side of [sides.baseline, sides.candidate]) {
      assertRunnable(
        side,
        new Set(steps.filter((s) => s.tool !== undefined && s.tool !== "git").map((s) => s.tool)),
      );
    }
    const docs = {};
    const warnings = [];
    const failures = [];
    const raws = {};
    const starts = {};
    const baseRepo = { repo: join(base.dir, "repo"), env: hermeticEnv(join(base.dir, "home")) };
    const run = async (key, since, attempt) => {
      const start = starts[key];
      const copy = join(workDir, attempt === undefined ? key : `${key}-${attempt}`);
      return runSide({
        side: sides[key],
        steps,
        caseEnv: testCase.env,
        stdin: testCase.stdin,
        pristine: start.dir,
        before: start.stat,
        copy,
        bin: join(workDir, `${key}-bin`),
        baseCommits: start.commits,
        baseRepo,
        since,
      });
    };
    const since = {};
    for (const key of ["baseline", "candidate"]) {
      since[key] = Date.now();
      starts[key] = await prepareState(base, testCase.before, sides[key], workDir, key);
      // Every run starts from the same stat tree of its pristine directory, taken once.
      if (base.stat === undefined) base.stat = await statTree(base.dir);
      starts[key].stat ??= base.stat;
      raws[key] = await run(key, testCase.before.length === 0 ? undefined : since[key]);
    }
    // Events and records made in one second come out in the order of their random ids. When the
    // two sides wrote the same events in other orders, the sides run again on fresh copies, in
    // turn, and every run is kept, until some run of one side came out in the order of some run of
    // the other; those two are compared. Nothing is compared without order.
    const order = (raw) => raw.eventOrder;
    const tries = { baseline: [raws.baseline], candidate: [raws.candidate] };
    const sameEvents = () =>
      order(raws.baseline) !== null &&
      order(raws.candidate) !== null &&
      order(raws.baseline).sorted === order(raws.candidate).sorted;
    const match = () => {
      const keys = new Map(tries.baseline.map((raw) => [order(raw)?.key, raw]));
      const other = tries.candidate.find((raw) => keys.has(order(raw)?.key));
      return other === undefined
        ? null
        : { baseline: keys.get(order(other)?.key), candidate: other };
    };
    let attempts = 0;
    let found = sameEvents() ? match() : { baseline: raws.baseline, candidate: raws.candidate };
    while (found === null && attempts < ORDER_ATTEMPTS) {
      const key = attempts % 2 === 0 ? "candidate" : "baseline";
      // A fresh copy for each try: the earlier ones stay as they were, for the comparison.
      const raw = await run(
        `${key}`,
        testCase.before.length === 0 ? undefined : since[key],
        attempts,
      );
      tries[key].push(raw);
      attempts++;
      found = match();
    }
    const unordered = found === null;
    if (found !== null) Object.assign(raws, found);
    // The runs that were made again aren't compared line by line, since their order is another;
    // what doesn't depend on the order is, in every one of them: each step's exit, which streams
    // have text, and how many lines each has. A tool that is wrong only sometimes shows here. Each
    // side's runs are held to that side's compared run, which is compared line by line with the
    // other side's, allowed differences and all: a difference that a design asks for (a note on
    // stderr) is a line that the candidate's runs all have and the baseline's don't.
    const shapes = ["baseline", "candidate"].flatMap((key) =>
      tries[key]
        .filter((raw) => raw !== raws[key])
        .map((raw) => ({ name: sides[key].name, key, shape: shapeOf(raw) })),
    );
    const wrongShapes = shapes.filter((s) => s.shape !== shapeOf(raws[s.key]));
    for (const key of ["baseline", "candidate"]) {
      const side = sides[key];
      const raw = raws[key];
      const copy = raw.copy;
      for (const signal of raw.crashes) {
        warnings.push(`${side.name} was killed by ${signal} and run again: ${line}`);
      }
      for (const f of raw.failures) failures.push(`${side.name}: ${f}`);
      const real = await realpath(copy);
      const paths = [...new Set([copy, real])]
        .sort((a, b) => b.length - a.length)
        .map((p) => [p, "<copy>"]);
      const normaliser = createNormaliser({
        facts: base.facts,
        freshObjects: raw.freshObjects,
        freshSubjects: [...subjectsOf(raw)].filter((s) => !base.facts.subject.has(s)),
        texts: textsOf(raw),
        paths,
        versions: side.versions,
        tool: testCase.tool,
        window: raw.window,
        setupChecks: raw.setupChecks,
      });
      docs[key] = segments(raw, normaliser);
    }
    // Two sides that both fail the same way are not "equal": the run didn't test anything.
    if (failures.length > 0) throw new Error(failures.join("\n"));
    const applied = applyAllowed(
      sides.allowed,
      { command: `${testCase.tool} ${testCase.command}`, repo: base.name, line },
      docs.baseline,
      docs.candidate,
    );
    const [a, b] = [render(applied.baseline), render(applied.candidate)];
    if (attempts > 0)
      warnings.push(
        `ran ${attempts} more times for the order of events written in one second: ${line}`,
      );
    const diff = lineDiff(a, b, { labelA: sides.baseline.name, labelB: sides.candidate.name });
    if (unordered) {
      diff.unshift(
        `(the events came out in other orders in every one of ${attempts + 2} runs of the two sides: the order is the difference)`,
      );
    }
    for (const s of wrongShapes.reverse()) {
      diff.unshift(
        `(a run of ${s.name} made again for the order of its events: ${s.shape}; the compared run of ${s.name}: ${shapeOf(raws[s.key])})`,
      );
    }
    const equal = a === b && wrongShapes.length === 0;
    return {
      equal,
      diff,
      suggested: equal
        ? []
        : suggestAllowed(
            { command: `${testCase.tool} ${testCase.command}`, line },
            applied.baseline,
            applied.candidate,
          ),
      allowed: applied.used,
      warnings,
      repeated: attempts,
      baseline: render(docs.baseline),
      candidate: render(docs.candidate),
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
