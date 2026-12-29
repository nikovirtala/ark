// Tests of scripts/check-agent-setup.mjs on copies of ark's committed tree: the check fails when a
// committed setup file is edited, stays green when only the workspace's templates change (it runs
// the pinned releases, not the workspace), and says so when the registry can't be reached. The
// runs of the pinned releases need the registry, or an npm cache that holds them. Run:
// `node --test scripts/check-agent-setup.test.mjs`.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pinnedVersions, registryUnreachable } from "./check-agent-setup.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = join(root, "scripts/check-agent-setup.mjs");
const scratch = mkdtempSync(join(tmpdir(), "ark-r9-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });

/** A copy of the committed tree as a repository of its own, with one commit. */
function copyOfHead(name) {
  const dir = join(scratch, name);
  execFileSync("mkdir", [dir]);
  execFileSync("tar", ["-x", "-C", dir], {
    input: execFileSync("git", ["archive", "HEAD"], { cwd: root, maxBuffer: 1 << 28 }),
  });
  git(dir, "init", "-q");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "T");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "copy");
  return dir;
}

/** Commits what a test changed in the copy, since the check reads HEAD. */
function commit(dir, message) {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", message);
}

const check = (repo, env = {}) =>
  spawnSync(process.execPath, [SCRIPT, "--repo", repo], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

describe("the setup check runs the pinned releases", () => {
  it("fails, naming the file, when a committed setup file is edited", () => {
    const dir = copyOfHead("edited");
    appendFileSync(join(dir, ".kiro/hooks/before-edit.sh"), "# edited by hand\n");
    commit(dir, "edit a committed hook script");
    const r = check(dir);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /\.kiro\/hooks\/before-edit\.sh/);
    assert.doesNotMatch(r.stderr, /\.kiro\/hooks\/session-start\.sh/);
    // Names the ledger that the pinned tools ran with, and that it may be the reason.
    assert.match(r.stderr, /@nikovirtala\/adr@0\.12\.0 with @nikovirtala\/ledger@\d+\.\d+\.\d+/);
    assert.match(r.stderr, /ledger release that came out after the pin may be the reason/);
  });

  it("fails when a committed setup file loses its execute bit", () => {
    const dir = copyOfHead("mode");
    chmodSync(join(dir, ".claude/hooks/before-edit.sh"), 0o644);
    commit(dir, "drop the execute bit");
    const r = check(dir);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /\.claude\/hooks\/before-edit\.sh \(mode 100755, committed 100644\)/);
  });

  it("stays green when only the workspace's templates change", () => {
    const dir = copyOfHead("templates");
    // What the workspace's init would now write differently: the template of the hook scripts.
    appendFileSync(
      join(dir, "packages/ledger/src/surfaces/ark-setup.ts"),
      "\n// changed template\n",
    );
    commit(dir, "change a template of the workspace");
    const r = check(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /@nikovirtala\/adr@0\.12\.0 and @nikovirtala\/issues@0\.12\.0/);
  });

  it("says that the registry can't be reached, with exit 2, not that the setup differs", () => {
    const dir = copyOfHead("offline");
    const r = check(dir, {
      // Nothing listens on port 9, and an empty cache has nothing to run.
      npm_config_registry: "http://127.0.0.1:9",
      npm_config_cache: join(scratch, "empty-npm-cache"),
      npm_config_fetch_retries: "0",
    });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /the npm registry can't be reached/);
    assert.match(r.stderr, /not a difference in the setup/);
    assert.doesNotMatch(r.stderr, /R9 failed/);
  });
});

describe("a registry that doesn't answer", () => {
  it("is reported after the limit, with exit 2", async () => {
    // Accepts connections and never answers.
    const server = createServer(() => {});
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    try {
      const dir = copyOfHead("silent");
      const r = await new Promise((done) => {
        let stderr = "";
        const child = spawn(process.execPath, [SCRIPT, "--repo", dir], {
          env: {
            ...process.env,
            npm_config_registry: `http://127.0.0.1:${server.address().port}`,
            npm_config_cache: join(scratch, "silent-npm-cache"),
            ARK_R9_NPX_TIMEOUT_MS: "3000",
          },
        });
        child.stderr.on("data", (d) => {
          stderr += d;
        });
        child.on("close", (status) => done({ status, stderr }));
      });
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /the npm registry didn't answer in 3 s/);
      assert.match(r.stderr, /not a difference in the setup/);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("the pins", () => {
  const configs = (adr, issues) => (path) =>
    `[setup.pins]\n${path.includes("adr") ? `adr = "${adr}"\nissues = "9.9.9"` : `adr = "9.9.9"\nissues = "${issues}"`}\n`;

  it("reads each tool's pin from its own config", () => {
    assert.deepEqual(pinnedVersions(configs("0.12.0", "0.11.3")), {
      adr: "0.12.0",
      issues: "0.11.3",
    });
  });

  it("refuses a pin that is not an exact version", () => {
    assert.throws(() => pinnedVersions(configs("^0.12.0", "0.12.0")), /no exact version for adr/);
    assert.throws(() => pinnedVersions(() => "[setup]\n"), /no exact version for adr/);
  });
});

describe("registryUnreachable", () => {
  it("knows npm's network errors", () => {
    for (const text of [
      "npm error code ENOTFOUND",
      "npm error code EAI_AGAIN",
      "npm error code ETIMEDOUT",
      "npm error network request failed",
      "npm error code E503",
    ]) {
      assert.equal(registryUnreachable(text), true, text);
    }
  });

  it("doesn't take a missing version for a network error", () => {
    assert.equal(
      registryUnreachable("npm error code E404\nnpm error 404 No match found for version 9.9.9"),
      false,
    );
  });
});
