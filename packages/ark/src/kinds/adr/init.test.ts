import { readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { initDecisionLog, namesSkill } from "./init.js";
import { openDecisionLog } from "./log.js";
import { cliRepo, runAdr, seedDecision } from "./test-support/cli.js";
import { INDEX, INDEX_CONFIG } from "./test-support/index-repo.js";

/** The version this package runs as: what `init --setup` pins by default. */
const OWN_VERSION = (createRequire(import.meta.url)("../../../package.json") as { version: string })
  .version;

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

describe("initDecisionLog commit title (?57)", () => {
  const open = (r: TempRepo) => openDecisionLog({ cwd: r.root, gitOptions: { env: r.env } });
  const git = async (r: TempRepo, ...args: string[]) =>
    Buffer.from((await r.git.run(args)).stdout).toString("utf8");
  const subject = async (r: TempRepo) => (await git(r, "log", "-1", "--format=%s")).trim();

  it("titles a committing index-only init as the decision log", async () => {
    // A committed-index log whose index.md is missing from HEAD: adr's index step runs after the
    // skill step, so index.md never counts as a log file, yet writing it still sets up the log.
    const r = await cliRepo({ "docs/adr/adr.toml": INDEX_CONFIG });
    repos.push(r);
    await seedDecision(r, "Use Postgres", { accept: true, commit: true });
    // Drop index.md from HEAD, the index and the work tree so init regenerates it alone.
    await git(r, "rm", "-q", "-f", "--ignore-unmatch", "--", INDEX);
    await git(r, "commit", "-q", "-m", "drop the index", "--", INDEX);

    const doc = await initDecisionLog(await open(r), { commit: true });
    expect(doc.written).toEqual([INDEX]);
    expect(doc.commit).not.toBeNull();
    expect(await subject(r)).toBe("docs(adr): set up the decision log");
  });
});

describe("adr init --setup (the agent setup plumbing)", () => {
  const exists = (r: TempRepo, p: string) =>
    readFile(join(r.root, p)).then(
      () => true,
      () => false,
    );

  it("writes the MCP config, hooks, permissions and the committed lock for each harness", async () => {
    const r = await cliRepo();
    const run = runAdr(r, ["init", "--setup", "--no-commit"]);
    expect(run.status).toBe(0);
    expect(await exists(r, ".mcp.json")).toBe(true);
    expect(await exists(r, ".claude/settings.json")).toBe(true);
    expect(await exists(r, ".claude/hooks/session-start.sh")).toBe(true);
    expect(await exists(r, ".kiro/settings/mcp.json")).toBe(true);
    expect(await exists(r, "ark-setup.lock")).toBe(true);
    // The MCP pin is an exact version, and the env never carries ARK_ON_BEHALF_OF's value (R4/R8).
    const mcp = await readFile(join(r.root, ".mcp.json"), "utf8");
    expect(mcp).toContain(`@nikovirtala/adr@${OWN_VERSION}`);
    expect(mcp).not.toContain("workspace:");
    // Claude Code's config gives the variable an empty default, so an unset one arrives empty (?78).
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the expected shell placeholder
    expect(mcp).toContain("${ARK_ON_BEHALF_OF:-}");
    expect(await readFile(join(r.root, ".kiro/settings/mcp.json"), "utf8")).toContain(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the expected shell placeholder
      '"${ARK_ON_BEHALF_OF}"',
    );
    // The hook scripts are executable and the configs run them with sh (?77).
    for (const f of [
      ".claude/hooks/session-start.sh",
      ".claude/hooks/before-edit.sh",
      ".kiro/hooks/session-start.sh",
      ".kiro/hooks/before-edit.sh",
      ".kiro/hooks/protect-logs.sh",
    ]) {
      expect((await stat(join(r.root, f))).mode & 0o111, f).not.toBe(0);
    }
    const staged = (await r.git.run(["ls-files", "-s", ".claude/hooks", ".kiro/hooks"])).stdout;
    expect(Buffer.from(staged).toString("utf8")).not.toMatch(/^100644 .*\.sh$/m);
    // Claude Code loads the served skill, so only Kiro gets the file, and AGENTS.md names it.
    expect(await exists(r, ".claude/skills/adr/SKILL.md")).toBe(false);
    expect(await exists(r, ".kiro/skills/adr/SKILL.md")).toBe(true);
    expect(await readFile(join(r.root, "AGENTS.md"), "utf8")).toContain(
      "read .kiro/skills/adr/SKILL.md before changing architecture",
    );
  });

  it("writes no SKILL.md with only .claude, and points AGENTS.md at the served URI", async () => {
    const r = await cliRepo({ ".claude/keep": "" });
    const run = runAdr(r, ["init", "--setup", "--no-commit"]);
    expect(run.status).toBe(0);
    expect(await exists(r, ".claude/skills")).toBe(false);
    expect(await exists(r, ".kiro")).toBe(false);
    expect(await readFile(join(r.root, "AGENTS.md"), "utf8")).toContain(
      "read skill://adr/SKILL.md before changing architecture",
    );
  });

  it("still writes the file when asked: --skill with --setup, or alone", async () => {
    const r = await cliRepo({ ".claude/keep": "" });
    expect(runAdr(r, ["init", "--setup", "--skill", "--no-commit"]).status).toBe(0);
    expect(await exists(r, ".claude/skills/adr/SKILL.md")).toBe(true);
    // --skill without --setup writes the one default copy.
    const alone = await cliRepo();
    expect(runAdr(alone, ["init", "--skill", "--no-commit"]).status).toBe(0);
    expect(await exists(alone, ".claude/skills/adr/SKILL.md")).toBe(true);
    const dir = await cliRepo({ ".claude/keep": "" });
    expect(
      runAdr(dir, ["init", "--setup", "--skill", "--skill-dir", "docs/agents/adr", "--no-commit"])
        .status,
    ).toBe(0);
    expect(await exists(dir, "docs/agents/adr/SKILL.md")).toBe(true);
    expect(await exists(dir, ".claude/skills/adr/SKILL.md")).toBe(false);
    repos.push(r, alone, dir);
  });

  it("rewrites the wording of 0.4.0 to 0.8.0 and keeps a hand-written line that names the paths", async () => {
    const r = await cliRepo({ ".claude/keep": "", ".kiro/keep": "" });
    repos.push(r);
    expect(runAdr(r, ["init", "--setup", "--skill", "--no-commit"]).status).toBe(0);
    const hand =
      "Read the adr skill (.claude/skills/adr/SKILL.md, or .kiro/skills/adr/SKILL.md for Kiro; the two are identical) before architecture work.";
    await writeFile(
      join(r.root, "AGENTS.md"),
      `${hand}\n\nArchitecture decisions in this repository are managed by adr: read .claude/skills/adr/SKILL.md before changing architecture, and follow it.\n`,
    );
    expect(runAdr(r, ["init", "--setup", "--no-commit"]).status).toBe(0);
    const text = await readFile(join(r.root, "AGENTS.md"), "utf8");
    expect(text.split("\n")[0]).toBe(hand);
    expect(text).not.toContain("managed by adr: read");
  });

  it("removes the copy a 0.11.0 init wrote, and fixes the pointer, on a rerun", async () => {
    const r = await cliRepo({ ".claude/keep": "", ".kiro/keep": "" });
    repos.push(r);
    expect(runAdr(r, ["init", "--setup", "--skill", "--no-commit"]).status).toBe(0);
    const pointer = (p: string) =>
      `Architecture decisions in this repository are managed by adr: if your agent doesn't load skills, read ${p} before changing architecture, and follow it.`;
    await writeFile(join(r.root, "AGENTS.md"), `${pointer(".claude/skills/adr/SKILL.md")}\n`);
    const rerun = runAdr(r, ["init", "--setup", "--no-commit"]);
    expect(rerun.status).toBe(0);
    expect(await exists(r, ".claude/skills")).toBe(false);
    expect(await exists(r, ".kiro/skills/adr/SKILL.md")).toBe(true);
    expect(await readFile(join(r.root, "AGENTS.md"), "utf8")).toBe(
      `${pointer(".kiro/skills/adr/SKILL.md")}\n`,
    );
  });

  it("opts a piece out with --no-mcp and a harness out with --harness kiro", async () => {
    const r = await cliRepo();
    const run = runAdr(r, ["init", "--setup", "--no-mcp", "--harness", "kiro", "--no-commit"]);
    expect(run.status).toBe(0);
    expect(await exists(r, ".mcp.json")).toBe(false);
    expect(await exists(r, ".kiro/settings/mcp.json")).toBe(false);
    // Claude hooks still written; Kiro opted out entirely.
    expect(await exists(r, ".claude/hooks/session-start.sh")).toBe(true);
    expect(await exists(r, ".kiro/hooks/session-start.sh")).toBe(false);
  });

  it("marks the decision log's events generated in .gitattributes, keeping other lines (?86)", async () => {
    const r = await cliRepo({ ".gitattributes": "*.png binary\n" });
    expect(runAdr(r, ["init", "--setup", "--no-commit"]).status).toBe(0);
    expect(await readFile(join(r.root, ".gitattributes"), "utf8")).toBe(
      "*.png binary\ndocs/adr/events/** linguist-generated=true\n",
    );
    const lock = JSON.parse(await readFile(join(r.root, "ark-setup.lock"), "utf8")) as object;
    expect(lock).toHaveProperty("gitattributes.adr");
  });

  it("writes .gitattributes with every harness opted out, and skips it with --no-gitattributes", async () => {
    const none = await cliRepo();
    const args = ["init", "--setup", "--harness", "claude", "--harness", "kiro", "--no-commit"];
    expect(runAdr(none, args).status).toBe(0);
    expect(await exists(none, ".gitattributes")).toBe(true);
    expect(await exists(none, ".mcp.json")).toBe(false);
    expect(await exists(none, "package.json")).toBe(false);

    const skipped = await cliRepo();
    expect(runAdr(skipped, ["init", "--setup", "--no-gitattributes", "--no-commit"]).status).toBe(
      0,
    );
    expect(await exists(skipped, ".gitattributes")).toBe(false);
    expect(await exists(skipped, ".mcp.json")).toBe(true);
  });

  it("refuses --no-gitattributes without --setup", async () => {
    const r = await cliRepo();
    const run = runAdr(r, ["init", "--no-gitattributes"]);
    expect(run.stderr).toContain("--no-gitattributes needs --setup");
  });

  it("refuses --no-mcp without --setup", async () => {
    const r = await cliRepo();
    const run = runAdr(r, ["init", "--no-mcp"]);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("--no-mcp needs --setup");
  });
});

describe("namesSkill", () => {
  const ISSUES_POINTER =
    "Issues in this repository are tracked with issues: if your agent doesn't load skills, read .claude/skills/issues/SKILL.md before starting, continuing or finishing work, and follow it.";
  it.each<[string, string, boolean]>([
    ["read SKILL.md first", "SKILL.md", true],
    ["`SKILL.md`", "SKILL.md", true],
    ["(./SKILL.md)", "SKILL.md", true],
    ["See SKILL.md.", "SKILL.md", true],
    ["SKILL.md\r", "SKILL.md", true],
    ["# Agents\n\nread SKILL.md\n", "SKILL.md", true],
    [ISSUES_POINTER, "SKILL.md", false],
    ["../SKILL.md", "SKILL.md", false],
    ["x./SKILL.md", "SKILL.md", false],
    ["MY-SKILL.md", "SKILL.md", false],
    ["SKILL.md.bak", "SKILL.md", false],
    ["SKILL.mdx", "SKILL.md", false],
    [ISSUES_POINTER, ".claude/skills/issues/SKILL.md", true],
    ["see foo/.claude/skills/adr/SKILL.md", ".claude/skills/adr/SKILL.md", false],
    ["read c++ (x)/SKILL.md", "c++ (x)/SKILL.md", true],
    ["", "SKILL.md", false],
  ])("%j names %j: %s", (text, skill, expected) => {
    expect(namesSkill(text, skill)).toBe(expected);
  });
});
