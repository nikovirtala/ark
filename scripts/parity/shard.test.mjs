import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { CASES, EXPECTED_SKIPS } from "./cases.mjs";
import { combine } from "./combine.mjs";
import { REPOSITORIES } from "./repos.mjs";
import { shardOf, unexpectedSkips, unitsOf } from "./run.mjs";

describe("shards", () => {
  const all = unitsOf(CASES, REPOSITORIES);

  it("put every run of the list in exactly one shard, for every count of shards up to 12", () => {
    for (let n = 1; n <= 12; n++) {
      const seen = new Map();
      for (let i = 1; i <= n; i++)
        for (const u of shardOf(all, i, n)) seen.set(u.id, (seen.get(u.id) ?? 0) + 1);
      assert.equal(seen.size, all.length, `${n} shards`);
      assert.ok(
        [...seen.values()].every((c) => c === 1),
        `${n} shards: a run in two shards`,
      );
    }
  });

  it("are about as big as each other", () => {
    const sizes = [1, 2, 3, 4].map((i) => shardOf(all, i, 4).length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, sizes.join(", "));
  });

  it("refuse a shard that isn't one", () => {
    assert.throws(() => shardOf(all, 0, 3), /--shard/);
    assert.throws(() => shardOf(all, 4, 3), /--shard/);
    assert.throws(() => shardOf(all, 1, 0), /--shard/);
  });

  it("give every run an id of its own", () => {
    assert.equal(new Set(all.map((u) => u.id)).size, all.length);
  });
});

describe("combining the shards' results", () => {
  const result = (shard, of, o = {}) => ({
    shard,
    of,
    total: 10,
    units: 5,
    runs: 5,
    skipped: 0,
    unexpectedSkips: [],
    different: 0,
    errors: 0,
    used: [],
    seconds: 1,
    ...o,
  });
  const allowed = [
    {
      command: "issues close",
      part: "stdout",
      baseline: "a",
      candidate: "b",
      requirement: "ARK-1",
      reason: "r",
    },
  ];

  it("is good when every shard is there and together they made every run", () => {
    assert.deepEqual(combine([result(1, 2), result(2, 2)], []), []);
  });

  it("finds a shard that is missing, or there twice", () => {
    assert.match(combine([result(1, 2)], []).join("\n"), /shard 2\/2 left no result/);
    assert.match(
      combine([result(1, 2), result(1, 2), result(2, 2)], []).join("\n"),
      /shard 1\/2 left 2 results/,
    );
  });

  it("finds runs that no shard made", () => {
    assert.match(
      combine([result(1, 2), result(2, 2, { units: 4, runs: 4 })], []).join("\n"),
      /took 9 runs between them, and the list has 10/,
    );
  });

  it("finds a difference, an error and a skip that isn't expected", () => {
    const p = combine(
      [
        result(1, 2, { different: 1 }),
        result(2, 2, { errors: 1, unexpectedSkips: ["x was skipped"] }),
      ],
      [],
    ).join("\n");
    assert.match(p, /found 1 differences/);
    assert.match(p, /had 1 runs that failed/);
    assert.match(p, /x was skipped/);
  });

  it("finds an allowed difference that no shard used, and none when one did", () => {
    assert.match(combine([result(1, 2), result(2, 2)], allowed).join("\n"), /matches nothing/);
    assert.deepEqual(combine([result(1, 2, { used: [0] }), result(2, 2)], allowed), []);
  });

  it("refuses shards that ran with different options", () => {
    const p = combine(
      [
        result(1, 2, { options: { filter: null, repo: null, self: false } }),
        result(2, 2, { options: { filter: "issues", repo: null, self: false } }),
      ],
      [],
    );
    assert.match(p.join("\n"), /shard 2\/2 ran with .*"filter":"issues"/);
  });

  it("judges a run via ark and a run via the binaries each on its own, and wants both in CI", () => {
    const via = (v, shard, o = {}) =>
      result(shard, 2, { options: { filter: null, repo: null, self: false, via: v }, ...o });
    const both = [via("direct", 1), via("direct", 2), via("ark", 1), via("ark", 2)];
    assert.deepEqual(combine(both, [], { required: ["direct", "ark"] }), []);
    assert.match(
      combine(both.slice(0, 3), [], { required: ["direct", "ark"] }).join("\n"),
      /shard 2\/2 left no result \(via ark\)/,
    );
    assert.match(
      combine(both.slice(0, 2), [], { required: ["direct", "ark"] }).join("\n"),
      /no shard of the run via ark left a result/,
    );
    assert.match(
      combine(
        [via("direct", 1), via("direct", 2), via("ark", 1), via("ark", 2, { different: 1 })],
        [],
      ).join("\n"),
      /shard 2\/2 found 1 differences \(via ark\)/,
    );
  });

  it("wants both runs when combine.mjs is run as CI runs it, and is good with both", () => {
    const dir = mkdtempSync(join(tmpdir(), "ark-combine-"));
    try {
      const write = (name, r) => writeFileSync(join(dir, name), JSON.stringify(r));
      const via = (v) => ({
        ...result(1, 1),
        total: 5,
        options: { filter: null, repo: null, self: false, via: v },
      });
      const combineCli = () =>
        spawnSync(
          process.execPath,
          [fileURLToPath(new URL("./combine.mjs", import.meta.url)), dir],
          { encoding: "utf8" },
        );
      write("shard-direct-1.json", via("direct"));
      const only = combineCli();
      assert.equal(only.status, 1, only.stdout);
      assert.match(only.stdout, /problem: no shard of the run via ark left a result/);
      write("shard-ark-1.json", via("ark"));
      const both = combineCli();
      assert.doesNotMatch(both.stdout, /no shard of the run via/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is not good with no result at all", () => {
    assert.deepEqual(combine([], []), ["no shard left a result"]);
  });
});

describe("skips", () => {
  const skip = { repo: "ark", key: "issue.duplicate", tool: "issues", args: ["show"] };
  it("are an error unless the list of expected skips gives the reason", () => {
    assert.deepEqual(unexpectedSkips([skip], EXPECTED_SKIPS), []);
    assert.match(
      unexpectedSkips([{ ...skip, repo: "fixture" }], EXPECTED_SKIPS).join(),
      /no expected skip says why/,
    );
    assert.match(unexpectedSkips([skip], []).join(), /no expected skip says why/);
  });
  it("each have a reason", () => {
    for (const e of EXPECTED_SKIPS)
      assert.ok(typeof e.reason === "string" && e.reason.length > 10, JSON.stringify(e));
  });
});
