// Compares the published adr and issues (BASELINE_VERSION, from npm) with the workspace build, on
// copies of the same repositories: what they print, how they exit, what they write.
//
//   node scripts/parity/main.mjs [--filter <text>] [--repo <name>]... [--concurrency <n>]
//     [--shard <i>/<n>] [--repeat <n>] [--results <file>] [--list] [--self] [--timings]
//     [--lock-baseline] [--via direct|ark] [--packed <install dir or tarball>]
//
// --repeat makes every run of the list n times, each on fresh copies, to show that no difference
// comes and goes (a repeated run that differs is reported like any other, with its number).
// --shard runs the i-th of n parts of the list (every run is in exactly one part); --results
// writes what combine.mjs needs to check that all parts ran. --self runs the baseline against
// itself: it must show no difference, or the normalisation is wrong. --lock-baseline writes the baseline's lockfile.
// --via ark runs the workspace build as `ark adr` and `ark issues` (default `direct`: the binaries
// `adr` and `issues`), which must print, exit and write the same.
// --packed runs the packed package instead of the workspace build (ark-package/3.7): a directory
// where `npm install <tarball>` of @nikovirtala/ark was run (outside the workspace), or the
// tarball itself, which is installed in a temporary directory first (scripts/test-packed.mjs
// makes both). --via then picks `node_modules/.bin/adr` and `issues`, or `ark adr` and `ark issues`.
//
// Needs `pnpm build` first, and the npm registry the first time (the baseline is installed under
// $ARK_PARITY_CACHE, default <tmp>/ark-parity). It reads the workspace and writes only under
// $ARK_PARITY_WORK (default a fresh directory in <tmp>, removed at the end); it never writes in the
// repository it runs from, and git may only use the file protocol.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { lockBaseline } from "./baseline.mjs";
import { CASES, EXPECTED_SKIPS } from "./cases.mjs";
import { installTarball, isTarball } from "./packed.mjs";
import { describeFailure, summary, timings } from "./report.mjs";
import { prepareRepos, REPOSITORIES } from "./repos.mjs";
import { plan, runAll, shardOf, unexpectedSkips, unitsOf } from "./run.mjs";
import { resolveSides } from "./sides.mjs";

const { values } = parseArgs({
  options: {
    filter: { type: "string" },
    repo: { type: "string", multiple: true },
    concurrency: { type: "string" },
    shard: { type: "string" },
    repeat: { type: "string" },
    results: { type: "string" },
    list: { type: "boolean", default: false },
    self: { type: "boolean", default: false },
    timings: { type: "boolean", default: false },
    "lock-baseline": { type: "boolean", default: false },
    via: { type: "string", default: "direct" },
    packed: { type: "string" },
  },
});

/** `--shard 2/3` as [2, 3]. */
function parseShard(text) {
  const m = /^(\d+)\/(\d+)$/.exec(text);
  if (m === null) throw new Error(`--shard needs <i>/<n>, for example 2/3, not "${text}"`);
  return [Number(m[1]), Number(m[2])];
}

async function main() {
  if (values["lock-baseline"]) {
    console.log(`wrote ${await lockBaseline()}`);
    return 0;
  }
  const started = Date.now();
  const names = values.repo ?? REPOSITORIES;
  const cases = CASES.filter(
    (c) => values.filter === undefined || `${c.tool} ${c.args.join(" ")}`.includes(values.filter),
  );
  const all = unitsOf(cases, names);
  const sharded = values.shard === undefined ? all : shardOf(all, ...parseShard(values.shard));
  const repeat = Number(values.repeat ?? 1);
  if (!Number.isInteger(repeat) || repeat < 1) {
    throw new Error(`--repeat needs a whole number from 1, not "${values.repeat}"`);
  }
  const units =
    repeat === 1
      ? sharded
      : Array.from({ length: repeat }, (_, k) =>
          sharded.map((u) => ({ ...u, id: `${u.id}-r${k + 1}` })),
        ).flat();
  if (units.length === 0) {
    throw new Error(
      `nothing to run: ${cases.length} cases match --filter ${JSON.stringify(values.filter ?? "")} on ${names.join(", ")}${values.shard === undefined ? "" : ` in shard ${values.shard}`}`,
    );
  }
  if (values.packed !== undefined && values.self) {
    throw new Error("--packed and --self can't be combined: --self runs no candidate");
  }
  // A tarball is installed in a directory of its own, outside the workspace, removed at the end.
  const installed =
    values.packed !== undefined && isTarball(values.packed)
      ? await mkdtemp(join(tmpdir(), "ark-parity-packed-"))
      : undefined;
  const workRoot =
    process.env.ARK_PARITY_WORK ?? (await mkdtemp(join(tmpdir(), "ark-parity-work-")));
  try {
    if (installed !== undefined) await installTarball(resolve(values.packed), installed);
    const sides = await resolveSides({
      self: values.self,
      via: values.via,
      ...(values.packed === undefined ? {} : { packed: installed ?? resolve(values.packed) }),
    });
    const bases = await prepareRepos({
      baseline: sides.baseline,
      root: join(workRoot, "bases"),
      names: [...new Set(units.map((u) => u.repo))],
    });
    console.error(`repositories ready after ${((Date.now() - started) / 1000).toFixed(1)} s`);
    const { runs, skipped } = plan(units, cases, bases);
    const unexplained = unexpectedSkips(skipped, EXPECTED_SKIPS);
    for (const m of unexplained) console.error(`problem: ${m}`);
    if (values.list) {
      for (const r of runs) console.log(`${r.repo}\t${r.command}`);
      return unexplained.length > 0 ? 1 : 0;
    }
    if (runs.length === 0) throw new Error("no run is left after the skips; nothing was compared");
    const { results, used } = await runAll({
      runs,
      sides,
      workRoot,
      concurrency: Number(values.concurrency ?? availableParallelism()),
      onResult: (r) => {
        if (!r.equal) console.log(`${describeFailure(r)}\n`);
      },
    });
    const seconds = (Date.now() - started) / 1000;
    const different = results.filter((r) => !r.equal);
    console.log(summary({ results, skipped, problems: unexplained, seconds, sides }));
    if (values.timings) console.log(timings(results));
    if (values.results !== undefined) {
      await mkdir(dirname(resolve(values.results)), { recursive: true });
      const [shard, of] = values.shard === undefined ? [1, 1] : parseShard(values.shard);
      await writeFile(
        values.results,
        `${JSON.stringify({
          shard,
          of,
          // What the list was made of: shards of one run must agree on it (combine.mjs).
          options: {
            filter: values.filter ?? null,
            repo: values.repo ?? null,
            self: values.self,
            via: values.via,
            packed: values.packed !== undefined,
          },
          total: all.length,
          units: units.length,
          runs: results.length,
          skipped: skipped.length,
          unexpectedSkips: unexplained,
          different: different.length,
          errors: results.filter((r) => r.error !== null).length,
          repeated: results.filter((r) => (r.repeated ?? 0) > 0).length,
          moreRuns: results.reduce((s, r) => s + (r.repeated ?? 0), 0),
          used: [...used],
          seconds,
        })}\n`,
      );
    }
    // Entries of the allowed list that no run used are an error only when every run was made.
    const complete =
      values.filter === undefined && values.repo === undefined && values.shard === undefined;
    if (complete) {
      const { checkAllowed } = await import("./allowed.mjs");
      const problems = checkAllowed(sides.allowed, used);
      for (const p of problems) console.log(`problem: ${p}`);
      if (problems.length > 0) return 1;
    }
    return different.length > 0 || unexplained.length > 0 ? 1 : 0;
  } finally {
    if (process.env.ARK_PARITY_WORK === undefined)
      await rm(workRoot, { recursive: true, force: true });
    if (installed !== undefined) await rm(installed, { recursive: true, force: true });
  }
}

try {
  process.exitCode = await main();
} catch (e) {
  console.error(`parity: ${e instanceof Error ? e.message : e}`);
  if (process.env.ARK_PARITY_DEBUG) console.error(e);
  process.exitCode = 1;
}
