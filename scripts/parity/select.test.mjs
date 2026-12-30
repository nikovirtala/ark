import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runProcess } from "./observe.mjs";
import { selects, selectsSelf } from "./select.mjs";

describe("whether CI runs the comparison", () => {
  it("runs it for anything that adr and issues are built or run from", () => {
    for (const path of [
      "packages/adr/src/cli/show.ts",
      "packages/ledger/package.json",
      "packages/issues/src/skill.md",
      "scripts/parity/cases.mjs",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "package.json",
      "tsconfig.base.json",
      "tsconfig.json",
      "mise.toml",
      ".npmrc",
      ".github/workflows/ci.yml",
      "AGENTS.md",
      "ark-setup.lock",
      ".kiro/hooks/before-edit.sh",
      "a-new-kind-of-file.yaml",
    ]) {
      assert.equal(selects([path]), true, path);
      assert.equal(selects(["docs/design/ark-package.md", path]), true, path);
    }
  });

  it("skips it only when every changed file is a document or a log", () => {
    assert.equal(
      selects([
        "docs/design/ark-package.md",
        "docs/issues/index.md",
        "docs/issues/events/abcd1234/x.yaml",
        "docs/adr/index.md",
      ]),
      false,
    );
    assert.equal(
      selects([
        "README.md",
        ".changeset/brave-cats.md",
        "packages/adr/README.md",
        "packages/issues/CHANGELOG.md",
        "packages/ark/src/kinds/adr/README.md",
        "packages/ark/src/kinds/adr/CHANGELOG.md",
        "packages/ark/src/kinds/issues/README.md",
        "packages/ark/src/kinds/issues/CHANGELOG.md",
        "LICENSE",
      ]),
      false,
    );
  });

  it("runs the baseline against itself only for what it depends on", () => {
    for (const p of [
      "scripts/parity/cases.mjs",
      "scripts/parity/baseline-locks/0.12.0.json",
      ".github/workflows/ci.yml",
      "pnpm-lock.yaml",
    ]) {
      assert.equal(selectsSelf([p]), true, p);
    }
    for (const p of [
      "packages/adr/src/cli/show.ts",
      "packages/ledger/package.json",
      "docs/x.md",
      "tsconfig.json",
    ]) {
      assert.equal(selectsSelf([p]), false, p);
    }
  });

  it("runs it when it can't tell what changed", () => {
    assert.equal(selects([]), true);
  });

  it("runs it for a source file that is moved into docs/", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ark-parity-select-"));
    try {
      const env = {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "T",
        GIT_AUTHOR_EMAIL: "t@example.com",
        GIT_COMMITTER_NAME: "T",
        GIT_COMMITTER_EMAIL: "t@example.com",
      };
      const git = (...args) => execFileSync("git", args, { cwd: dir, env });
      git("init", "-q", "-b", "main");
      await mkdir(join(dir, "packages/adr/src"), { recursive: true });
      await writeFile(join(dir, "packages/adr/src/show.ts"), "export const show = 1;\n".repeat(20));
      git("add", "-A");
      git("commit", "-q", "-m", "initial");
      git("update-ref", "refs/remotes/origin/main", "HEAD");
      git("checkout", "-q", "-b", "move");
      await mkdir(join(dir, "docs"), { recursive: true });
      git("mv", "packages/adr/src/show.ts", "docs/show.ts");
      git("commit", "-q", "-m", "move");
      const script = fileURLToPath(new URL("./select.mjs", import.meta.url));
      const r = await runProcess(process.execPath, [script, "pull_request", "main"], {
        cwd: dir,
        env,
      });
      assert.equal(r.stdout, "parity=true\nself=false\n", r.stderr);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("fails on a base that git can't diff against, and runs on a push", async () => {
    const script = fileURLToPath(new URL("./select.mjs", import.meta.url));
    const bad = await runProcess(
      process.execPath,
      [script, "pull_request", "no-such-branch-anywhere"],
      { cwd: process.cwd(), env: process.env },
    );
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /git diff against origin\/no-such-branch-anywhere failed/);
    const push = await runProcess(process.execPath, [script, "push"], {
      cwd: process.cwd(),
      env: process.env,
    });
    assert.equal(push.stdout, "parity=true\nself=true\n");
  });
});

describe("the jobs of the comparison's tests", () => {
  it("run every test file of scripts/parity, each once", () => {
    const ci = readFileSync(
      fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)),
      "utf8",
    );
    const listed = [...ci.matchAll(/scripts\/parity\/[\w-]+\.test\.mjs/g)].map((m) =>
      m[0].split("/").at(-1),
    );
    const present = readdirSync(fileURLToPath(new URL(".", import.meta.url))).filter((f) =>
      f.endsWith(".test.mjs"),
    );
    assert.deepEqual([...listed].sort(), [...present].sort());
  });
});
