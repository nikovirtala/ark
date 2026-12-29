import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { hooksRepo, runAdr } from "../test-support/cli.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function repo(): Promise<TempRepo> {
  const r = await hooksRepo();
  repos.push(r);
  return r;
}

/** `adr init --setup --no-commit`: writes ark's whole agent setup into the work tree. */
function setUp(r: TempRepo): void {
  const out = runAdr(r, ["init", "--setup", "--no-commit"]);
  expect(out.status, out.stderr).toBe(0);
}

// ?60 (ram953kt), design "doctor": R5 and R6.
describe("adr doctor", { timeout: 120_000 }, () => {
  it("reports a complete setup and exits 0", async () => {
    const r = await repo();
    setUp(r);
    expect(runAdr(r, ["hooks", "install"]).status).toBe(0);
    const out = runAdr(r, ["doctor"]);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain("adr: agent setup is complete");
  });

  it("reports this clone's missing git hooks with the fixing command, without exiting 1", async () => {
    const r = await repo();
    setUp(r);
    const out = runAdr(r, ["doctor"]);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain("this clone lacks adr's git hooks");
    expect(out.stdout).toContain("adr doctor --fix-clone");
    const json = JSON.parse(runAdr(r, ["doctor", "--json"]).stdout);
    expect(json.gaps.map((g: { kind: string }) => g.kind)).toEqual(["clone-hooks"]);
    // The fix installs them, and the next report is complete.
    expect(runAdr(r, ["doctor", "--fix-clone"]).status).toBe(0);
    expect(runAdr(r, ["doctor"]).stdout).toContain("adr: agent setup is complete");
  });

  it("does not ask for a prepare script the repository didn't ask for", async () => {
    const r = await repo();
    await r.write("package.json", '{"name":"x","scripts":{}}\n');
    setUp(r);
    expect(runAdr(r, ["hooks", "install"]).status).toBe(0);
    const json = JSON.parse(runAdr(r, ["doctor", "--json"]).stdout);
    expect(json.pieces.map((p: { id: string }) => p.id)).not.toContain("prepare");
    expect(json.gaps).toEqual([]);
  });

  it("exits 1 and names the fixing command when a piece is missing (R5)", async () => {
    const r = await repo();
    setUp(r);
    await rm(join(r.root, ".claude/hooks/session-start.sh"), { force: true });
    const out = runAdr(r, ["doctor"]);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain(".claude/hooks/session-start.sh");
    expect(out.stdout).toContain("adr init --setup");
    const json = JSON.parse(runAdr(r, ["doctor", "--json"]).stdout);
    expect(json.format).toBe("adr-doctor/v1");
    expect(json.exit).toBe(1);
    expect(json.gaps.some((g: { kind: string }) => g.kind === "missing")).toBe(true);
  });

  it("reports a piece someone changed as 'changed', without exiting 1", async () => {
    const r = await repo();
    setUp(r);
    await r.write(".claude/settings.json", "{}\n");
    const json = JSON.parse(runAdr(r, ["doctor", "--json"]).stdout);
    // Only the hand-edited settings is a changed gap; nothing is missing, so exit 0.
    expect(json.exit).toBe(0);
    const settings = json.gaps.find((g: { id: string }) => g.id === "claude.settings") as
      | { kind: string }
      | undefined;
    expect(settings?.kind).toBe("changed");
  });

  it("installs this clone's git hooks with --fix-clone (R6)", async () => {
    const r = await repo();
    setUp(r);
    for (const h of ["pre-commit", "commit-msg", "pre-push", "post-merge"]) {
      expect(existsSync(join(r.git.gitDir, "hooks", h))).toBe(false);
    }
    const out = runAdr(r, ["doctor", "--fix-clone"]);
    expect(out.status, out.stderr).toBe(0);
    for (const h of ["pre-commit", "commit-msg", "pre-push", "post-merge"]) {
      expect(existsSync(join(r.git.gitDir, "hooks", h))).toBe(true);
    }
  });
});

describe("adr doctor: an installed SKILL.md against the one adr serves", {
  timeout: 120_000,
}, () => {
  it("finds the copies init --setup wrote current, and reports one that was edited", async () => {
    const r = await repo();
    setUp(r);
    expect(runAdr(r, ["hooks", "install"]).status).toBe(0);
    expect(runAdr(r, ["doctor"]).stdout).toContain("adr: agent setup is complete");
    const file = join(r.root, ".kiro/skills/adr/SKILL.md");
    await writeFile(file, `${await readFile(file, "utf8")}\nA stale paragraph.\n`);
    const out = runAdr(r, ["doctor"]);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain(
      ".kiro/skills/adr/SKILL.md: this SKILL.md differs from the one adr ",
    );
    expect(out.stdout).toContain("adr init --setup");
    const json = JSON.parse(runAdr(r, ["doctor", "--json"]).stdout);
    expect(json.gaps.map((g: { kind: string }) => g.kind)).toEqual(["skill-differs"]);
    expect(json.exit).toBe(0);
  });
});
