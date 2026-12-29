/**
 * End to end, with the BUILT CLIs: a repository set up by the published 0.11.0 (`npx`) carries
 * Claude Code's SKILL.md copies; rerunning `init --setup` with this build removes them, keeps
 * Kiro's, rewrites the AGENTS.md pointers it wrote and leaves `doctor` with no skill gap. Then the
 * built `adr mcp` and `issues mcp` serve their skills to a v2 SkillsClient in that repository,
 * which holds no `.claude/skills`. Set ARK_E2E_EVIDENCE to a file path to write the before and
 * after (tree, AGENTS.md, `doctor --json`, skills/list) there, for a pull request description.
 */
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pkg from "../../../package.json" with { type: "json" };
import { CLI, cliRepo, requireBuilt } from "./test-support/cli.js";
import { cliEnv } from "./test-support/decision-arbs.js";

const TIMEOUT = 600_000;
/** The release before this change: it writes `.claude/skills/<tool>/SKILL.md`. */
const PUBLISHED = "0.11.0";
const ISSUES_CLI = join(CLI, "..", "..", "..", "issues", "dist", "cli.js");
const ENV = { ARK_ON_BEHALF_OF: "niko@example.com" };

interface Gap {
  readonly id: string;
  readonly kind: string;
}

describe("init --setup retires Claude's SKILL.md copies (built CLIs, published 0.11.0 first)", () => {
  let r: TempRepo;
  const closers: (() => Promise<void>)[] = [];
  const evidence: string[] = [];

  const env = () => cliEnv(r, ENV);
  /** `<tool> …args` from the build under test. */
  const built = (tool: "adr" | "issues", args: string[]) => {
    const out = spawnSync(
      process.execPath,
      [requireBuilt(tool === "adr" ? CLI : ISSUES_CLI), ...args],
      { cwd: r.root, env: env(), encoding: "utf8" },
    );
    return { status: out.status, stdout: out.stdout, stderr: out.stderr };
  };
  /** `<tool> …args` from the published release, through npx. */
  const published = (tool: "adr" | "issues", args: string[], version = PUBLISHED) => {
    const out = spawnSync("npx", ["-y", `@nikovirtala/${tool}@${version}`, ...args], {
      cwd: r.root,
      env: env(),
      encoding: "utf8",
    });
    return { status: out.status, stdout: out.stdout, stderr: out.stderr };
  };
  const git = (args: string[]) =>
    spawnSync("git", args, { cwd: r.root, env: env(), encoding: "utf8" }).stdout;
  const tree = () =>
    git(["ls-files", ".claude", ".kiro"])
      .split("\n")
      .filter((f) => /skills|SKILL/.test(f) || f.includes("skills"))
      .sort();
  const pointers = async () =>
    (await readFile(join(r.root, "AGENTS.md"), "utf8"))
      .split("\n")
      .filter((l) => l.includes("doesn't load skills"));
  const doctor = (tool: "adr" | "issues") => {
    const out = built(tool, ["doctor", "--json"]);
    return JSON.parse(out.stdout) as { gaps: Gap[]; exit: number };
  };
  const skillGaps = (tool: "adr" | "issues") =>
    doctor(tool)
      .gaps.filter((g) => g.kind.startsWith("skill-"))
      .map((g) => `${g.id}: ${g.kind}`);

  beforeAll(async () => {
    r = await cliRepo({
      // Skills the repository owns, in both harnesses' directories; init never touches them.
      ".claude/skills/own/SKILL.md": "# Own\n",
      ".kiro/skills/own/SKILL.md": "# Own\n",
    });
  }, TIMEOUT);

  afterAll(async () => {
    await Promise.all(closers.map((close) => close()));
    await r?.dispose();
    if (process.env.ARK_E2E_EVIDENCE !== undefined) {
      await writeFile(process.env.ARK_E2E_EVIDENCE, `${evidence.join("\n")}\n`);
    }
  });

  it(
    "removes both Claude copies and fixes both pointers, keeping Kiro's and the repository's own",
    async () => {
      for (const tool of ["adr", "issues"] as const) {
        const run = published(tool, ["init", "--setup", "--commit"]);
        expect(run.status, run.stderr).toBe(0);
      }
      const before = tree();
      expect(before).toEqual([
        ".claude/skills/adr/SKILL.md",
        ".claude/skills/issues/SKILL.md",
        ".claude/skills/own/SKILL.md",
        ".kiro/skills/adr/SKILL.md",
        ".kiro/skills/issues/SKILL.md",
        ".kiro/skills/own/SKILL.md",
      ]);
      const pointersBefore = await pointers();
      expect(pointersBefore).toHaveLength(2);
      expect(pointersBefore.join("\n")).toContain("read .claude/skills/adr/SKILL.md");
      expect(pointersBefore.join("\n")).toContain("read .claude/skills/issues/SKILL.md");
      const gapsBefore = {
        adr: skillGaps("adr"),
        issues: skillGaps("issues"),
      };
      expect(gapsBefore).toEqual({
        adr: ["claude.skill.adr: skill-redundant"],
        issues: ["claude.skill.issues: skill-redundant"],
      });
      const doctorBefore = { adr: doctor("adr"), issues: doctor("issues") };

      for (const tool of ["adr", "issues"] as const) {
        const run = built(tool, ["init", "--setup", "--commit"]);
        expect(run.status, run.stderr).toBe(0);
      }
      const after = tree();
      expect(after).toEqual([
        ".claude/skills/own/SKILL.md",
        ".kiro/skills/adr/SKILL.md",
        ".kiro/skills/issues/SKILL.md",
        ".kiro/skills/own/SKILL.md",
      ]);
      const pointersAfter = await pointers();
      expect(pointersAfter).toHaveLength(2);
      expect(pointersAfter.join("\n")).toContain("read .kiro/skills/adr/SKILL.md");
      expect(pointersAfter.join("\n")).toContain("read .kiro/skills/issues/SKILL.md");
      expect(pointersAfter.join("\n")).not.toContain(".claude/skills");
      expect(skillGaps("adr")).toEqual([]);
      expect(skillGaps("issues")).toEqual([]);
      const doctorAfter = { adr: doctor("adr"), issues: doctor("issues") };
      expect(git(["status", "--porcelain"]).trim()).toBe("");

      // A second rerun changes nothing.
      const head = git(["rev-parse", "HEAD"]);
      for (const tool of ["adr", "issues"] as const) {
        expect(built(tool, ["init", "--setup", "--commit"]).status).toBe(0);
      }
      expect(git(["rev-parse", "HEAD"])).toBe(head);
      expect(git(["status", "--porcelain"]).trim()).toBe("");

      evidence.push(
        `published: @nikovirtala/adr@${PUBLISHED}, @nikovirtala/issues@${PUBLISHED}; built: adr ${pkg.version}`,
        `tree before:\n  ${before.join("\n  ")}`,
        `tree after:\n  ${after.join("\n  ")}`,
        `AGENTS.md pointer lines before:\n  ${pointersBefore.join("\n  ")}`,
        `AGENTS.md pointer lines after:\n  ${pointersAfter.join("\n  ")}`,
        `doctor --json gaps before: ${JSON.stringify({ adr: doctorBefore.adr.gaps, issues: doctorBefore.issues.gaps }, null, 1)}`,
        `doctor --json gaps after: ${JSON.stringify({ adr: doctorAfter.adr.gaps, issues: doctorAfter.issues.gaps }, null, 1)}`,
      );
    },
    TIMEOUT,
  );

  it(
    "serves both skills to a v2 SkillsClient in a repository with no .claude/skills copy",
    async () => {
      // Claude alone: no file anywhere for the tools, and the pointers name the served URIs.
      await r.git.run(["rm", "-r", "-q", "-f", ".kiro"]);
      await r.git.run(["rm", "-r", "-q", "-f", ".claude/skills/own"]);
      const files = git(["ls-files", ".claude", ".kiro"]);
      expect(files).not.toContain("SKILL.md");
      for (const tool of ["adr", "issues"] as const) {
        const cli = tool === "adr" ? CLI : ISSUES_CLI;
        const client = new Client({ name: "e2e-retire", version: "1.0.0" });
        await client.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: [requireBuilt(cli), "mcp"],
            cwd: r.root,
            env: env() as Record<string, string>,
          }),
        );
        closers.push(() => client.close());
        const skills = new SkillsClient(client);
        expect(skills.supported).toBe(true);
        const { skills: listed } = await skills.list();
        expect(listed.map((s) => s.uri)).toEqual([`skill://${tool}/SKILL.md`]);
        const { skill } = await skills.get(`skill://${tool}/SKILL.md`);
        const file = await skills.read(skill);
        expect(file.verified).toBe(true);
        expect(file.text).toContain(`name: ${tool}`);
        evidence.push(
          `${tool} mcp skills/list (no .claude/skills, no .kiro/skills): ${JSON.stringify(listed.map((s) => ({ uri: s.uri, name: s.frontmatter.name })))}; skills/get read verified=${file.verified}, ${file.bytes.length} bytes`,
        );
      }
    },
    TIMEOUT,
  );
  it(
    "rewrites the pointer wording of 0.8.0, which says no 'if your agent doesn't load skills'",
    async () => {
      // 0.8.0 of both tools has no --setup: init --skill writes the Claude copy and the old line.
      const old = await cliRepo({ ".kiro/skills/own/SKILL.md": "# Own\n" });
      const saved = r;
      r = old;
      try {
        for (const tool of ["adr", "issues"] as const) {
          const run = published(tool, ["init", "--skill", "--commit"], "0.8.0");
          expect(run.status, run.stderr).toBe(0);
        }
        const beforeText = (await readFile(join(r.root, "AGENTS.md"), "utf8")).split("\n");
        const oldLines = beforeText.filter((l) => /^(Architecture|Issues) .*: read /.test(l));
        expect(oldLines).toHaveLength(2);
        expect(oldLines.join("\n")).toContain("read .claude/skills/adr/SKILL.md");
        expect(oldLines.join("\n")).toContain("read .claude/skills/issues/SKILL.md");
        const treeBefore = tree();
        for (const tool of ["adr", "issues"] as const) {
          const run = built(tool, ["init", "--setup", "--commit"]);
          expect(run.status, run.stderr).toBe(0);
        }
        const after = (await readFile(join(r.root, "AGENTS.md"), "utf8"))
          .split("\n")
          .filter((l) => l.includes("Architecture decisions") || l.includes("Issues in this"));
        expect(after).toHaveLength(2);
        expect(after.join("\n")).toContain("read .kiro/skills/adr/SKILL.md");
        expect(after.join("\n")).toContain("read .kiro/skills/issues/SKILL.md");
        expect(after.join("\n")).not.toContain(".claude/skills");
        expect(tree().filter((f) => f.startsWith(".claude/skills"))).toEqual([]);
        expect(skillGaps("adr")).toEqual([]);
        expect(skillGaps("issues")).toEqual([]);
        expect(git(["status", "--porcelain"]).trim()).toBe("");
        evidence.push(
          `from adr 0.8.0 and issues 0.8.0 (init --skill):`,
          `tree before:\n  ${treeBefore.join("\n  ")}`,
          `AGENTS.md pointer lines before:\n  ${oldLines.join("\n  ")}`,
          `tree after (built init --setup):\n  ${tree().join("\n  ")}`,
          `AGENTS.md pointer lines after:\n  ${after.join("\n  ")}`,
        );
      } finally {
        await r.dispose();
        r = saved;
      }
    },
    TIMEOUT,
  );
});
