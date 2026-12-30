// Joins the results of the shards of one run (main.mjs --shard i/n --results <file>) and says
// whether the run as a whole is good: every shard is there, together they made every run, none
// differed, no skip is unexplained, and every allowed difference was used by some shard.
//
//   node scripts/parity/combine.mjs <directory with the result files>
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ALLOWED_DIFFERENCES, checkAllowed } from "./allowed.mjs";

/**
 * The problems of a list of shard results, as messages; none means the run is good. The results
 * of a run `via` ark and of one via the binaries are two runs: each must be complete on its own
 * (results from before `via` existed count as direct), and every one in `required` must be there.
 */
export function combine(results, allowed = ALLOWED_DIFFERENCES, { required = [] } = {}) {
  if (results.length === 0) return ["no shard left a result"];
  const vias = new Map();
  for (const r of results) {
    const via = r.options?.via ?? "direct";
    vias.set(via, [...(vias.get(via) ?? []), r]);
  }
  const problems = [];
  for (const via of required) {
    if (!vias.has(via)) problems.push(`no shard of the run via ${via} left a result`);
  }
  for (const [via, group] of vias) {
    problems.push(...combineOne(group, vias.size > 1 ? ` (via ${via})` : ""));
  }
  const used = new Set(results.flatMap((r) => r.used));
  problems.push(...checkAllowed(allowed, used));
  return problems;
}

function combineOne(results, where) {
  const problems = [];
  const of = results[0].of;
  const options = JSON.stringify(results[0].options ?? null);
  for (const r of results) {
    if (r.of !== of || r.total !== results[0].total)
      problems.push("the shards disagree on how the list is split");
    if (JSON.stringify(r.options ?? null) !== options) {
      problems.push(
        `shard ${r.shard}/${r.of} ran with ${JSON.stringify(r.options ?? null)}, and shard ${results[0].shard}/${of} with ${options}`,
      );
    }
  }
  for (let i = 1; i <= of; i++) {
    const n = results.filter((r) => r.shard === i).length;
    if (n === 0) problems.push(`shard ${i}/${of} left no result`);
    if (n > 1) problems.push(`shard ${i}/${of} left ${n} results`);
  }
  const units = results.reduce((s, r) => s + r.units, 0);
  if (units !== results[0].total) {
    problems.push(
      `the shards took ${units} runs between them, and the list has ${results[0].total}`,
    );
  }
  for (const r of results) {
    if (r.runs + r.skipped !== r.units)
      problems.push(
        `shard ${r.shard}/${of} ran ${r.runs} and skipped ${r.skipped} of its ${r.units}`,
      );
    if (r.different > 0) problems.push(`shard ${r.shard}/${of} found ${r.different} differences`);
    if (r.errors > 0) problems.push(`shard ${r.shard}/${of} had ${r.errors} runs that failed`);
    for (const s of r.unexpectedSkips) problems.push(`shard ${r.shard}/${of}: ${s}`);
  }
  return problems.map((p) => `${p}${where}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  if (dir === undefined) {
    console.error("usage: node scripts/parity/combine.mjs <directory>");
    process.exit(2);
  }
  const names = (await readdir(dir, { recursive: true })).filter((n) => n.endsWith(".json"));
  const results = await Promise.all(
    names.map(async (n) => JSON.parse(await readFile(join(dir, n), "utf8"))),
  );
  // CI runs the list as the binaries and as `ark adr` and `ark issues` (.github/workflows/ci.yml).
  const problems = combine(results, ALLOWED_DIFFERENCES, { required: ["direct", "ark"] });
  const runs = results.reduce((s, r) => s + r.runs, 0);
  const seconds = results.map((r) => r.seconds.toFixed(0)).join(", ");
  const repeated = results.reduce((s, r) => s + (r.repeated ?? 0), 0);
  console.log(
    `${results.length} shards made ${runs} runs of ${results[0]?.total} (${seconds} s each); ${repeated} runs were made again for the order of their events`,
  );
  for (const p of problems) console.log(`problem: ${p}`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
