// Tests of scripts/test-shards.mjs, the number of CI jobs for each package's tests: the jobs it
// lists, that vitest puts every test file into exactly one shard, and that
// scripts/check-test-durations.mjs judges the reports of shards. Run:
// `node --test scripts/test-shards.test.mjs`.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { SHARDS, shardArgs, shardsOf, testJobs } from "./test-shards.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

describe("the jobs of the test matrix", () => {
  it("runs each package in one job, named after it, but ark, with the numbers in the file today", () => {
    assert.deepEqual(testJobs(["ark", "ledger"]), ["ark 1/3", "ark 2/3", "ark 3/3", "ledger"]);
    for (const [pkg, n] of Object.entries(SHARDS)) assert.equal(n, pkg === "ark" ? 3 : 1);
  });

  it("splits a package into `<package> <i>/<n>` jobs, each shard once", () => {
    const shards = { issues: 3 };
    assert.deepEqual(testJobs(["ark", "issues", "ledger"], shards), [
      "ark",
      "issues 1/3",
      "issues 2/3",
      "issues 3/3",
      "ledger",
    ]);
    assert.deepEqual(shardArgs("issues", shards), ["1/3", "2/3", "3/3"]);
  });

  it("gives a package that isn't listed one job, and refuses a number that isn't one", () => {
    assert.equal(shardsOf("new-package", {}), 1);
    for (const bad of [0, -1, 1.5, "2", null]) {
      assert.throws(() => shardsOf("ark", { ark: bad }), /not a positive integer/);
    }
  });

  it("prints the jobs as JSON for the workflow, and none for no package", () => {
    const run = (arg) =>
      execFileSync(process.execPath, [join(root, "scripts/test-shards.mjs"), arg]).toString();
    assert.deepEqual(JSON.parse(run('["deployment","ledger"]')), ["deployment", "ledger"]);
    assert.deepEqual(JSON.parse(run("[]")), []);
  });
});

/** The test files of a package that `vitest run --shard <shard>` would run, relative to it. */
function filesOf(pkg, shard) {
  const out = execFileSync(
    "pnpm",
    ["exec", "vitest", "list", "--filesOnly", ...(shard === null ? [] : [`--shard=${shard}`])],
    { cwd: join(root, "packages", pkg), stdio: ["ignore", "pipe", "pipe"] },
  ).toString();
  return out.split("\n").filter((l) => l.trim() !== "");
}

describe("every test file runs in exactly one shard", () => {
  const packages = readdirSync(join(root, "packages")).filter((d) => {
    const manifest = join(root, "packages", d, "package.json");
    return existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).scripts?.test;
  });
  assert.ok(packages.length > 0);
  for (const pkg of packages) {
    // The shard count CI uses, and others, so a later split is covered before it is made.
    for (const n of new Set([shardsOf(pkg), 2, 3, 5])) {
      it(`${pkg} in ${n}`, () => {
        const all = filesOf(pkg, null);
        const shards = shardArgs(pkg, { [pkg]: n }).map((s) => filesOf(pkg, s));
        assert.equal(shards.length, n);
        assert.deepEqual(shards.flat().sort(), [...all].sort());
        assert.equal(new Set(shards.flat()).size, all.length, "a file is in two shards");
      });
    }
  }
});

describe("check-test-durations with the reports of shards", () => {
  const report = (dir, name, files) => {
    const path = join(dir, name);
    writeFileSync(
      path,
      JSON.stringify({
        testResults: files.map(([file, seconds]) => ({
          name: join(root, "packages/ledger/src", file),
          startTime: 0,
          endTime: seconds * 1000,
        })),
      }),
    );
    return path;
  };
  const run = (...args) =>
    spawnSync(process.execPath, [join(root, "scripts/check-test-durations.mjs"), ...args], {
      encoding: "utf8",
    });

  it("judges each shard's report as the job it is, and names the file that breaks the rule", () => {
    const dir = mkdtempSync(join(tmpdir(), "ark-shard-reports-"));
    try {
      // 4 workers: a shard's share is its total over 4. 60 s of 100 s is over 25 s.
      const one = report(dir, "issues-1.json", [
        ["a.test.ts", 60],
        ["b.test.ts", 20],
        ["c.test.ts", 20],
      ]);
      const two = report(dir, "issues-2.json", [
        ["d.test.ts", 12],
        ["e.test.ts", 12],
        ["f.test.ts", 12],
        ["g.test.ts", 12],
      ]);
      const r = run("--workers", "4", one, two);
      assert.equal(r.status, 1, r.stderr);
      assert.match(r.stdout, /packages\/ledger: 3 files, 100s in total/);
      assert.match(r.stdout, /packages\/ledger: 4 files, 48s in total/);
      assert.match(r.stdout, /a\.test\.ts: 60s is over the 25s share/);
      assert.doesNotMatch(r.stdout, /d\.test\.ts/);
      assert.equal(run("--workers", "4", two).status, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
