// The command line: what it refuses, and what it leaves behind.
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { cacheDir } from "./baseline.mjs";
import { runProcess } from "./observe.mjs";

const MAIN = fileURLToPath(new URL("./main.mjs", import.meta.url));
let work;
before(async () => {
  work = await mkdtemp(join(tmpdir(), "ark-parity-main-"));
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

/** main.mjs with these arguments, its temporary directory `tmp`, and the given variables. */
const main = (args, env = {}) =>
  runProcess(process.execPath, [MAIN, ...args], {
    cwd: work,
    env: { ...process.env, ARK_PARITY_CACHE: cacheDir(), ...env },
    timeoutMs: 600_000,
  });

describe("main.mjs", () => {
  it("fails when nothing is left to run", async () => {
    const r = await main(["--filter", "nosuchthing"]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /nothing to run: 0 cases match --filter "nosuchthing"/);
  });

  it("refuses a shard that isn't one", async () => {
    const r = await main(["--shard", "3/2"]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--shard needs <i>\/<n> with 1 <= i <= n/);
  });

  it("makes every run n times with --repeat, and refuses a count that isn't one", async () => {
    const once = await main(["--list", "--repo", "empty", "--filter", "adr verify"]);
    const twice = await main([
      "--list",
      "--repo",
      "empty",
      "--filter",
      "adr verify",
      "--repeat",
      "2",
    ]);
    assert.equal(once.code, 0, once.stderr);
    assert.equal(twice.code, 0, twice.stderr);
    const lines = (r) => r.stdout.split("\n").filter((l) => l !== "");
    assert.ok(lines(once).length > 0);
    assert.deepEqual(lines(twice), [...lines(once), ...lines(once)]);
    const bad = await main(["--repeat", "0"]);
    assert.equal(bad.code, 1);
    assert.match(bad.stderr, /--repeat needs a whole number from 1/);
  });

  it("leaves nothing in the temporary directory after --list", async () => {
    const tmp = await mkdtemp(join(work, "tmp-"));
    const r = await main(["--list", "--repo", "empty"], {
      TMPDIR: tmp,
      ARK_PARITY_WORK: undefined,
    });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^empty\tadr init$/m);
    assert.deepEqual(await readdir(tmp), []);
  });

  it("says why when npm can't be reached, soon, and leaves nothing behind", async () => {
    const cache = await mkdtemp(join(work, "cache-"));
    const tmp = await mkdtemp(join(work, "tmp-"));
    const started = Date.now();
    const r = await main(["--repo", "fixture", "--filter", "adr --version"], {
      ARK_PARITY_CACHE: cache,
      ARK_PARITY_REGISTRY: "http://127.0.0.1:9/",
      ARK_PARITY_NPM_CACHE: join(tmp, "npm-cache"),
      ARK_PARITY_NPM_RETRIES: "0",
      TMPDIR: tmp,
    });
    const seconds = (Date.now() - started) / 1000;
    assert.equal(r.code, 1);
    assert.match(
      r.stderr,
      /can't install the baseline \(@nikovirtala\/adr and issues 0\.12\.0\) from npm:\n.*(ECONNREFUSED|connect)/s,
    );
    assert.ok(seconds < 60, `took ${seconds} s`);
    assert.deepEqual(await readdir(cache), []);
    assert.deepEqual(
      (await readdir(tmp)).filter((n) => n !== "npm-cache"),
      [],
    );
  });
});
