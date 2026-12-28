import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { hermeticEnv } from "./env.mjs";

const run = promisify(execFile);

describe("the environment of a case", () => {
  it("is the same whatever the caller's own is", () => {
    const keep = { ...process.env };
    Object.assign(process.env, {
      EDITOR: "vim",
      VISUAL: "vim",
      ARK_AGENT: "x",
      ARK_ON_BEHALF_OF: "y",
      TZ: "Asia/Tokyo",
      GIT_DIR: "/elsewhere",
    });
    try {
      const env = hermeticEnv("/home/case");
      for (const name of ["EDITOR", "VISUAL", "ARK_AGENT", "ARK_ON_BEHALF_OF", "GIT_DIR"])
        assert.equal(env[name], undefined, name);
      assert.equal(env.TZ, "UTC");
      assert.equal(env.HOME, "/home/case");
      assert.equal(env.GIT_CONFIG_GLOBAL, "/home/case/.gitconfig");
      assert.equal(env.GIT_AUTHOR_EMAIL, "parity@example.com");
    } finally {
      for (const k of ["EDITOR", "VISUAL", "ARK_AGENT", "ARK_ON_BEHALF_OF", "TZ", "GIT_DIR"]) {
        if (keep[k] === undefined) delete process.env[k];
        else process.env[k] = keep[k];
      }
    }
  });

  it("lets a case set a variable and remove one", () => {
    const env = hermeticEnv("/h", { ARK_AGENT: "claude-code", TZ: undefined });
    assert.equal(env.ARK_AGENT, "claude-code");
    assert.equal("TZ" in env, false);
  });

  it("lets git use the file protocol only, so nothing reaches a remote", async () => {
    const env = hermeticEnv("/nonexistent");
    for (const url of [
      "https://127.0.0.1:9/x.git",
      "ssh://127.0.0.1:9/x.git",
      "git://127.0.0.1:9/x.git",
    ]) {
      const r = await run("git", ["ls-remote", url], { env }).then(
        () => ({ failed: false, stderr: "" }),
        (e) => ({ failed: true, stderr: String(e.stderr) }),
      );
      assert.equal(r.failed, true, url);
      assert.match(r.stderr, /not allowed/, url);
    }
  });
});
