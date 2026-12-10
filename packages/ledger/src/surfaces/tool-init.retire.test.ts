import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { exampleMachineKind as kind } from "../testing/example-machine-kind.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import { parseCommitTemplate } from "./commit-message.js";
import { setupSkillOption } from "./skill-copies.js";
import { initToolLog, type ToolInitOptions, type ToolInitSpec } from "./tool-init.js";
import { openToolLog } from "./tool-log.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

const TEXT = "# Widget skill\n";
const OLD = "# An older widget skill\n";
const wrote = (t: string) => t === TEXT || t === OLD;
const pointer = (skill: string) => `Widgets are managed by widget: read ${skill}.`;
/** The wording an earlier release wrote. */
const oldPointer = (skill: string) => `Widgets are managed by widget: if you can, read ${skill}.`;
const CLAUDE = ".claude/skills/widget/SKILL.md";
const KIRO = ".kiro/skills/widget/SKILL.md";
const URI = "skill://widget/SKILL.md";

const spec: ToolInitSpec = {
  tool: "widget",
  config: {
    index: "none",
    autoCommit: false,
    commitSubject: parseCommitTemplate("docs(widget): {action} {title}", {
      vars: { action: 20 },
      where: "widget.toml: commit.subject",
    }),
  },
  starterConfig: ({ template }) => `template = ${JSON.stringify(template)}\n`,
  builtins: { plain: "# Plain\n" },
  defaultTemplates: ["plain"],
  templateChoices: "plain",
  skillText: TEXT,
  agentsPointer: pointer,
  indexStep: "after-skill",
  renderIndex: async () => "# Widgets\n",
  shallowNote: (at) => `${at} not written: shallow`,
  indexAfter: (root) => `Then run widget index for ${root}.`,
  rerun: "Running widget init again commits nothing.",
  action: "set up",
  commitTitle: () => "the widget log",
};

/** A repository that already has its log, so init has only the skill step to do. */
async function repo(files: Record<string, string>): Promise<TempRepo> {
  const r = await createTempRepo({
    files: {
      "README.md": "x\n",
      "log/widget.toml": 'template = "plain"\n',
      "log/templates/plain.md": "# Plain\n",
      ...files,
    },
  });
  repos.push(r);
  return r;
}

type Harnesses = Parameters<typeof setupSkillOption>[0]["harnesses"];

/** `widget init --setup`'s skill step for `harnesses`, over the repository's files. */
async function rerun(
  r: TempRepo,
  harnesses: Harnesses,
  o: { requested?: boolean; dir?: string; force?: string[]; commit?: boolean } = {},
) {
  const log = await openToolLog({ cwd: r.root, tool: "widget", kind, gitOptions: { env: r.env } });
  const skill = setupSkillOption({
    tool: "widget",
    version: "2.0.0",
    harnesses,
    requested: o.requested ?? false,
    dir: o.dir ?? null,
    shipped: wrote,
    pointers: (skill) => [oldPointer(skill), pointer(skill)],
  });
  const options: ToolInitOptions = {
    skill,
    commit: o.commit ?? false,
    setup: { harnesses: [], servers: {} as never, shared: {} as never, force: new Set(o.force) },
  };
  return initToolLog(log, spec, options);
}

const text = (r: TempRepo, path: string) => readFile(join(r.root, path), "utf8");
const exists = (r: TempRepo, path: string) =>
  readFile(join(r.root, path)).then(
    () => true,
    () => false,
  );
const out = async (r: TempRepo, args: string[]) =>
  new TextDecoder().decode((await r.git.run(args)).stdout);
const staged = async (r: TempRepo) =>
  (await out(r, ["diff", "--cached", "--name-status"])).trim().split("\n").filter(Boolean);

/** A repository set up by the release before this one: both Claude copies and the pointer. */
const OLD_LAYOUT = {
  ".claude/settings.json": "{}\n",
  [CLAUDE]: TEXT,
  ".kiro/settings/mcp.json": "{}\n",
  [KIRO]: TEXT,
  "AGENTS.md": `# Agents\n\n${pointer(CLAUDE)}\n`,
};

describe("init --setup retires the copies earlier releases wrote", () => {
  it("writes no file for Claude alone, and points AGENTS.md at the served URI", async () => {
    const r = await repo({ ".claude/settings.json": "{}\n" });
    const res = await rerun(r, ["claude"]);
    expect(res.skill).toBeNull();
    expect(res.written).toEqual(
      ["log/widget.toml", "log/templates/plain.md", "AGENTS.md"].filter((p) =>
        res.written.includes(p),
      ),
    );
    expect(await exists(r, CLAUDE)).toBe(false);
    expect(await exists(r, ".claude/skills")).toBe(false);
    expect(await text(r, "AGENTS.md")).toBe(`${pointer(URI)}\n`);
  });

  it("writes Kiro's file, and Claude's none, for both", async () => {
    const r = await repo({ ".claude/settings.json": "{}\n", ".kiro/settings/mcp.json": "{}\n" });
    const res = await rerun(r, ["claude", "kiro"]);
    expect(res.skill).toBe(KIRO);
    expect(await text(r, KIRO)).toBe(TEXT);
    expect(await exists(r, CLAUDE)).toBe(false);
    expect(await text(r, "AGENTS.md")).toBe(`${pointer(KIRO)}\n`);
  });

  it("deletes the Claude copy, its emptied directories and the stale pointer, staged", async () => {
    const r = await repo(OLD_LAYOUT);
    const res = await rerun(r, ["claude", "kiro"]);
    expect(res.removed).toEqual([CLAUDE]);
    expect(await exists(r, CLAUDE)).toBe(false);
    expect(await exists(r, ".claude/skills")).toBe(false);
    expect(await exists(r, ".claude/settings.json")).toBe(true);
    expect(await text(r, KIRO)).toBe(TEXT);
    expect(await text(r, "AGENTS.md")).toBe(`# Agents\n\n${pointer(KIRO)}\n`);
    expect(await staged(r)).toEqual([`D\t${CLAUDE}`, "M\tAGENTS.md"].sort());
  });

  it("removes a copy an earlier release wrote, by its text", async () => {
    const r = await repo({ ".claude/settings.json": "{}\n", [CLAUDE]: OLD });
    const res = await rerun(r, ["claude"]);
    expect(res.removed).toEqual([CLAUDE]);
    expect(res.notes).toEqual([]);
  });

  it("commits the deletion with the rest when asked", async () => {
    const r = await repo(OLD_LAYOUT);
    const res = await rerun(r, ["claude", "kiro"], { commit: true });
    expect(res.commit).not.toBeNull();
    expect(
      (await out(r, ["show", "--name-status", "--format=", "HEAD"])).trim().split("\n").sort(),
    ).toEqual([`D\t${CLAUDE}`, "M\tAGENTS.md"].sort());
    expect((await out(r, ["status", "--porcelain"])).trim()).toBe("");
  });

  it("keeps an edited copy, with a note naming the file and the command that removes it", async () => {
    const r = await repo({ ...OLD_LAYOUT, [CLAUDE]: `${TEXT}My own rule.\n` });
    const res = await rerun(r, ["claude", "kiro"]);
    expect(res.removed).toEqual([]);
    expect(await text(r, CLAUDE)).toBe(`${TEXT}My own rule.\n`);
    expect(res.notes).toEqual([
      `${CLAUDE} differs from the skill widget wrote, so it stays; widget 2.0.0 serves the skill through MCP and this harness needs no file; remove it with widget init --setup --force claude.skill.widget`,
    ]);
    // the copy still exists, so the pointer naming it is not stale; the kiro file is added after it
    expect(await text(r, "AGENTS.md")).toContain(pointer(CLAUDE));
  });

  it("removes an edited copy with --force <piece>", async () => {
    const r = await repo({ ...OLD_LAYOUT, [CLAUDE]: `${TEXT}My own rule.\n` });
    const res = await rerun(r, ["claude", "kiro"], { force: ["claude.skill.widget"] });
    expect(res.removed).toEqual([CLAUDE]);
    expect(await exists(r, CLAUDE)).toBe(false);
  });

  it("never touches another skill, and keeps the directories that still hold one", async () => {
    const r = await repo({
      ...OLD_LAYOUT,
      ".claude/skills/other/SKILL.md": "# Other\n",
      ".claude/skills/widget/notes.md": "mine\n",
    });
    await rerun(r, ["claude", "kiro"]);
    expect(await text(r, ".claude/skills/other/SKILL.md")).toBe("# Other\n");
    expect(await exists(r, CLAUDE)).toBe(false);
    expect(await text(r, ".claude/skills/widget/notes.md")).toBe("mine\n");
  });

  it("removes the emptied widget directory but keeps .claude/skills with another skill in it", async () => {
    const r = await repo({ ...OLD_LAYOUT, ".claude/skills/other/SKILL.md": "# Other\n" });
    await rerun(r, ["claude", "kiro"]);
    expect(await exists(r, ".claude/skills/widget")).toBe(false);
    expect(await exists(r, ".claude/skills/other/SKILL.md")).toBe(true);
  });

  it("leaves a hand-written pointer, with a note", async () => {
    const hand = `Read ${CLAUDE} before touching widgets.`;
    const r = await repo({ ...OLD_LAYOUT, "AGENTS.md": `${hand}\n` });
    const res = await rerun(r, ["claude", "kiro"]);
    expect(await text(r, "AGENTS.md")).toBe(`${hand}\n\n${pointer(KIRO)}\n`);
    expect(res.notes).toContain(
      `AGENTS.md names ${CLAUDE}, which widget no longer writes; the line isn't the one init wrote, so it stays; point it at ${KIRO}`,
    );
  });

  it("changes nothing on a second run", async () => {
    const r = await repo(OLD_LAYOUT);
    await rerun(r, ["claude", "kiro"], { commit: true });
    const head = (await out(r, ["rev-parse", "HEAD"])).trim();
    const res = await rerun(r, ["claude", "kiro"], { commit: true });
    expect(res.written).toEqual([]);
    expect(res.removed).toEqual([]);
    expect(res.commit).toBeNull();
    expect(res.notes).toEqual([]);
    expect((await out(r, ["rev-parse", "HEAD"])).trim()).toBe(head);
  });

  it("changes nothing on a second run with only .claude", async () => {
    const r = await repo({
      ".claude/settings.json": "{}\n",
      [CLAUDE]: TEXT,
      "AGENTS.md": `${pointer(CLAUDE)}\n`,
    });
    await rerun(r, ["claude"], { commit: true });
    expect(await text(r, "AGENTS.md")).toBe(`${pointer(URI)}\n`);
    const res = await rerun(r, ["claude"], { commit: true });
    expect(res.written).toEqual([]);
    expect(res.commit).toBeNull();
  });

  it("replaces the URI line by the file's once a harness that needs one appears", async () => {
    const r = await repo({ ".claude/settings.json": "{}\n", "AGENTS.md": `${pointer(URI)}\n` });
    await rerun(r, ["claude", "kiro"]);
    expect(await text(r, "AGENTS.md")).toBe(`${pointer(KIRO)}\n`);
  });

  it("leaves a copy alone when the harness was opted out", async () => {
    const r = await repo(OLD_LAYOUT);
    const res = await rerun(r, ["kiro"]);
    expect(res.removed).toEqual([]);
    expect(await exists(r, CLAUDE)).toBe(true);
  });
});

describe("init --setup rewrites the pointer wordings earlier releases wrote", () => {
  it("replaces an old-wording line in place, for both harnesses", async () => {
    const r = await repo({
      ...OLD_LAYOUT,
      "AGENTS.md": `# Agents\n\n${oldPointer(CLAUDE)}\n\nOther text.\n`,
    });
    await rerun(r, ["claude", "kiro"]);
    expect(await text(r, "AGENTS.md")).toBe(`# Agents\n\n${pointer(KIRO)}\n\nOther text.\n`);
  });

  it("replaces an old-wording line with the served URI for Claude alone", async () => {
    const r = await repo({
      ".claude/settings.json": "{}\n",
      [CLAUDE]: TEXT,
      "AGENTS.md": `${oldPointer(CLAUDE)}\n`,
    });
    await rerun(r, ["claude"]);
    expect(await text(r, "AGENTS.md")).toBe(`${pointer(URI)}\n`);
  });

  it("replaces an old-wording URI line once a file is written", async () => {
    const r = await repo({ ...OLD_LAYOUT, "AGENTS.md": `${oldPointer(URI)}\n` });
    await rerun(r, ["claude", "kiro"]);
    expect(await text(r, "AGENTS.md")).toBe(`${pointer(KIRO)}\n`);
  });

  it("keeps a hand-written line that names both paths, and drops the old line it already covers", async () => {
    const hand =
      "Agents: read the widget skill (.claude/skills/widget/SKILL.md, or .kiro/skills/widget/SKILL.md for Kiro; the two are identical).";
    const r = await repo({ ...OLD_LAYOUT, "AGENTS.md": `${hand}\n\n${oldPointer(CLAUDE)}\n` });
    await rerun(r, ["claude", "kiro"]);
    // The hand-written line already names the Kiro file, so the stale line goes and none is added.
    expect(await text(r, "AGENTS.md")).toBe(`${hand}\n\n`);
  });

  it("leaves a lone hand-written line naming both paths as it is", async () => {
    const hand =
      "Agents: read the widget skill (.claude/skills/widget/SKILL.md, or .kiro/skills/widget/SKILL.md for Kiro; the two are identical).";
    const r = await repo({ ...OLD_LAYOUT, "AGENTS.md": `${hand}\n` });
    await rerun(r, ["claude", "kiro"]);
    expect((await text(r, "AGENTS.md")).split("\n")[0]).toBe(hand);
  });
});

describe("an explicit --skill still writes the file", () => {
  it("writes Claude's copy too, and retires nothing", async () => {
    const r = await repo({ ...OLD_LAYOUT });
    await rerun(r, ["claude", "kiro"], { requested: true });
    expect(await exists(r, CLAUDE)).toBe(true);
    expect(await exists(r, KIRO)).toBe(true);
  });

  it("writes Claude's copy for Claude alone", async () => {
    const r = await repo({ ".claude/settings.json": "{}\n" });
    const res = await rerun(r, ["claude"], { requested: true });
    expect(res.skill).toBe(CLAUDE);
    expect(await text(r, CLAUDE)).toBe(TEXT);
    expect(await text(r, "AGENTS.md")).toBe(`${pointer(CLAUDE)}\n`);
  });

  it("writes --skill-dir besides the files harnesses need", async () => {
    const r = await repo({ ".kiro/settings/mcp.json": "{}\n" });
    const res = await rerun(r, ["kiro"], { requested: true, dir: "docs/agents/widget" });
    expect(res.skill).toBe("docs/agents/widget/SKILL.md");
    expect(await exists(r, KIRO)).toBe(true);
    expect(await exists(r, CLAUDE)).toBe(false);
  });
});
