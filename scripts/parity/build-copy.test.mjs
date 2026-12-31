// A copy of the workspace build bundles ledger, as the package does (ark-package/3.7): it has no
// package `ledger`, and a change to "ledger" lands in the chunk of ark's dist that holds the text.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { copyBuild } from "./build-copy.mjs";

let work;
before(async () => {
  work = await mkdtemp(join(tmpdir(), "ark-build-copy-test-"));
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

/** The built `.js` files of a copy, by name, with their text. */
async function chunks(build) {
  const dist = join(build.dir, "node_modules/@nikovirtala/ark/dist");
  const out = new Map();
  for (const f of (await readdir(dist)).filter((n) => n.endsWith(".js"))) {
    out.set(f, await readFile(join(dist, f), "utf8"));
  }
  return out;
}

describe("a copy of the workspace build", () => {
  it("has the package ark and no package ledger", async () => {
    const build = await copyBuild(join(work, "layout"));
    const scope = join(build.dir, "node_modules/@nikovirtala");
    assert.deepEqual(await readdir(scope), ["ark"]);
    assert.ok(!existsSync(join(scope, "ledger")));
    const side = await build.side("copy");
    assert.match(side.versions.ledger, /^\d+\.\d+\.\d+$/);
  });

  it('changes a text of ledger where the bundle holds it, once, in the chunk of "ledger"', async () => {
    const build = await copyBuild(join(work, "ledger-once"));
    const before = await chunks(build);
    const text = "does not take --ref; it works on the work tree";
    const holding = [...before].filter(([, t]) => t.includes(text)).map(([f]) => f);
    assert.equal(holding.length, 1, `${text} is in ${holding.join(", ")}`);
    await build.change("ledger", text, "doesn't take --ref; it works on the work tree");
    const after = await chunks(build);
    const changed = [...after].filter(([f, t]) => t !== before.get(f)).map(([f]) => f);
    assert.deepEqual(changed, holding);
  });

  it("refuses a text of ledger that two chunks hold, unless every occurrence is asked for", async () => {
    const build = await copyBuild(join(work, "ledger-twice"));
    // "does not take --ref" is ledger's, and the message of `ark mcp` in dist/ark.js.
    await assert.rejects(build.change("ledger", "does not take --ref", "x"), /found 2/);
    await build.change("ledger", "does not take --ref", "doesn't take --ref", { every: true });
    const text = [...(await chunks(build)).values()].join("\n");
    assert.ok(!text.includes("does not take --ref"));
  });

  it("refuses a text that is nowhere", async () => {
    const build = await copyBuild(join(work, "nowhere"));
    await assert.rejects(build.change("ledger", "no such text, anywhere", "x"), /found 0/);
  });
});
