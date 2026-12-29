// Tests of scripts/check-workspace-tools.mjs. Run: `node --test scripts/check-workspace-tools.test.mjs`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { inPackages, lastEntry } from "./check-workspace-tools.mjs";

const SCRIPT = fileURLToPath(new URL("./check-workspace-tools.mjs", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "ark-tools-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const check = (root) => spawnSync(process.execPath, [SCRIPT, "--root", root], { encoding: "utf8" });

/**
 * A workspace in which `adr` and `issues` are programs at `where(tool)`, linked as an install does:
 * node_modules/.bin/<tool> is a symlink to the file.
 */
function fakeWorkspace(name, where) {
  const root = join(scratch, name);
  mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
  mkdirSync(join(root, "packages"), { recursive: true });
  writeFileSync(join(root, "package.json"), '{"name":"fake","private":true}\n');
  for (const tool of ["adr", "issues"]) {
    const file = join(root, where(tool));
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, `#!/usr/bin/env node\nconsole.log("0.0.0");\n`);
    chmodSync(file, 0o755);
    symlinkSync(file, join(root, "node_modules/.bin", tool));
  }
  return root;
}

describe("what pnpm exec really runs", () => {
  it("passes when both tools are files under packages/", () => {
    const root = fakeWorkspace("inside", (t) => `packages/${t}/dist/cli.js`);
    const r = check(root);
    assert.equal(r.status, 0, r.stderr);
  });

  it("fails when a tool is a file outside packages/, as an override would make it", () => {
    const root = fakeWorkspace("outside", (t) => `node_modules/@nikovirtala/${t}/dist/cli.js`);
    const r = check(root);
    assert.equal(r.status, 1, r.stderr);
    assert.match(
      r.stderr,
      /pnpm exec adr runs .*node_modules\/@nikovirtala\/adr\/dist\/cli\.js, outside/,
    );
    assert.match(r.stderr, /pnpm exec issues runs/);
  });

  it("fails with exit 2 when a tool doesn't run", () => {
    const root = fakeWorkspace("missing", (t) => `packages/${t}/dist/cli.js`);
    rmSync(join(root, "packages", "adr"), { recursive: true });
    const r = check(root);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /pnpm exec adr --version didn't run/);
  });
});

describe("helpers", () => {
  it("takes the last entry that was printed", () => {
    assert.equal(lastEntry("x\nark-entry:/a/pnpm.cjs\nark-entry:/b/cli.js\n"), "/b/cli.js");
    assert.equal(lastEntry("nothing"), null);
  });

  it("resolves symlinks before it compares", () => {
    const root = fakeWorkspace("links", (t) => `elsewhere/${t}.js`);
    mkdirSync(join(root, "packages/p"), { recursive: true });
    symlinkSync(join(root, "elsewhere/adr.js"), join(root, "packages/p/cli.js"));
    assert.equal(inPackages(join(root, "packages/p/cli.js"), root), false);
  });
});

it("passes on this repository", () => {
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
