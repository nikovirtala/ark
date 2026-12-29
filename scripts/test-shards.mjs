// How many CI jobs each package's tests run in: one number for each package, here and nowhere
// else. CI's `select` job turns the packages to test into the jobs of the test matrix with it, and
// `pnpm test:durations` runs each package in the same number of parts.
//
//   node scripts/test-shards.mjs '["ark","issues"]'    prints the matrix's jobs as JSON
//
// A package with n > 1 runs as n jobs, `vitest run --shard i/n` for i = 1..n. vitest gives each
// test file to exactly one shard, so every test runs once however many shards there are. A job is
// the package's name, or `<package> <i>/<n>` for a shard. Split a package when its tests take
// longer than the slowest of CI's other jobs (the parity shards, about 5 minutes), and by no more
// than that makes necessary: each job installs and builds the whole workspace first (about 1 min).
// A package that isn't listed runs in one job.
import { pathToFileURL } from "node:url";

/** Jobs per package, for the packages that have tests. */
export const SHARDS = Object.freeze({
  ark: 1,
  deployment: 1,
  issues: 1,
  ledger: 1,
});

/** The number of jobs a package's tests run in. */
export function shardsOf(pkg, shards = SHARDS) {
  const n = shards[pkg] === undefined ? 1 : shards[pkg];
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(
      `scripts/test-shards.mjs: ${pkg} has ${JSON.stringify(n)} shards, not a positive integer`,
    );
  }
  return n;
}

/** The shards of a package as vitest's `--shard` values (`1/3`), or `[null]` for one job. */
export function shardArgs(pkg, shards = SHARDS) {
  const n = shardsOf(pkg, shards);
  return n === 1 ? [null] : Array.from({ length: n }, (_, i) => `${i + 1}/${n}`);
}

/** The matrix's jobs for the packages to test, in order: `ark`, or `issues 1/2` and `issues 2/2`. */
export function testJobs(packages, shards = SHARDS) {
  return packages.flatMap((pkg) =>
    shardArgs(pkg, shards).map((s) => (s === null ? pkg : `${pkg} ${s}`)),
  );
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const packages = JSON.parse(process.argv[2] ?? "[]");
  if (!Array.isArray(packages) || packages.some((p) => typeof p !== "string")) {
    console.error("usage: node scripts/test-shards.mjs '<JSON array of package names>'");
    process.exit(2);
  }
  console.log(JSON.stringify(testJobs(packages)));
}
