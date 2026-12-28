// Runs a list of cases on both sides, in parallel, and collects the results. Which cases exist is
// not this file's business (cases.mjs); nor is how a pair of runs is compared (runner.mjs).
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { resolveCase, stepsOf, variants } from "./cases-core.mjs";
import { compareRun, labelOf } from "./runner.mjs";

/**
 * Every run that a list of cases makes, before any repository exists: one per case, repository and
 * format, in a fixed order. `repos` limits the repositories.
 * @returns {{ id: string, index: number, repo: string, format: string, json: boolean }[]}
 */
export function unitsOf(cases, repos) {
  const units = [];
  cases.forEach((testCase, index) => {
    for (const repo of testCase.repos ?? ["fixture"]) {
      if (repos !== undefined && !repos.includes(repo)) continue;
      for (const v of variants(testCase)) {
        units.push({
          id: `${index}-${repo}-${v.format}`,
          index,
          repo,
          format: v.format,
          json: v.json,
        });
      }
    }
  });
  return units;
}

/** The units of shard `i` of `n` (1-based): every unit is in exactly one shard. */
export function shardOf(units, i, n) {
  if (!Number.isInteger(n) || !Number.isInteger(i) || n < 1 || i < 1 || i > n) {
    throw new Error(`--shard needs <i>/<n> with 1 <= i <= n, not ${i}/${n}`);
  }
  return units.filter((_, position) => position % n === i - 1);
}

/**
 * The runs that the units make on the prepared repositories. A unit whose repository has no value
 * for a placeholder of its case is `skipped`, with the key it lacks.
 */
export function plan(units, cases, bases) {
  const runs = [];
  const skipped = [];
  for (const unit of units) {
    const testCase = cases[unit.index];
    const base = bases.get(unit.repo);
    if (base === undefined) throw new Error(`no repository ${unit.repo} was prepared`);
    const resolved = resolveCase(testCase, base.meta);
    if (resolved.missing !== undefined) {
      skipped.push({
        repo: unit.repo,
        key: resolved.missing,
        tool: testCase.tool,
        args: testCase.args,
      });
      continue;
    }
    const steps = stepsOf(resolved.case, unit.json);
    runs.push({
      id: unit.id,
      repo: unit.repo,
      base,
      testCase: resolved.case,
      format: unit.format,
      steps,
      command: steps.map(labelOf).join(" ; "),
    });
  }
  return { runs, skipped };
}

/** The skips that no entry of `expected` ({ repo, key, reason }) explains, as messages. */
export function unexpectedSkips(skipped, expected) {
  return skipped
    .filter((s) => !expected.some((e) => e.repo === s.repo && e.key === s.key))
    .map(
      (s) =>
        `${s.tool} ${s.args.join(" ")} on ${s.repo} was skipped for lack of {${s.key}}, and no expected skip says why`,
    );
}

/**
 * Runs every planned run, at most `concurrency` at a time.
 * @returns {Promise<{ results: object[], used: Set<number> }>}
 */
export async function runAll({
  runs,
  sides,
  workRoot,
  concurrency = availableParallelism(),
  onResult,
}) {
  const results = new Array(runs.length);
  const used = new Set();
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= runs.length) return;
      const run = runs[i];
      let result;
      try {
        const started = performance.now();
        const c = await compareRun({
          sides,
          testCase: run.testCase,
          steps: run.steps,
          base: run.base,
          workRoot: join(workRoot, "runs"),
          label: run.id,
          line: run.command,
        });
        for (const u of c.allowed) used.add(u);
        result = { run, ...c, error: null, ms: performance.now() - started };
      } catch (e) {
        result = { run, equal: false, diff: [], allowed: [], warnings: [], error: e };
      }
      results[i] = result;
      onResult?.(result);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, runs.length) }, worker));
  return { results, used };
}

/** `plan` for a list of cases on their own repositories (those of `bases`). */
export function planCases(cases, bases) {
  return plan(unitsOf(cases, [...bases.keys()]), cases, bases);
}
