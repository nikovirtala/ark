import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runProcess } from "./observe.mjs";
import { selects } from "./select.mjs";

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
        "LICENSE",
      ]),
      false,
    );
  });

  it("runs it when it can't tell what changed", () => {
    assert.equal(selects([]), true);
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
    assert.equal(push.stdout, "true\n");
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
