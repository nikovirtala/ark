import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { exampleMachineKind as kind } from "../testing/example-machine-kind.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import { runDoctor } from "./doctor.js";
import { openToolLog } from "./tool-log.js";

const SERVED = "---\nname: widget\ndescription: Use widget.\n---\n\n# Widget\n";
const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

async function doctor(
  files: Record<string, string>,
  skill: { shipped?: (t: string) => boolean; pointer?: (s: string) => string } = {},
) {
  const r = await createTempRepo({ files: { "README.md": "x\n" } });
  repos.push(r);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(r.root, path)), { recursive: true });
    await writeFile(join(r.root, path), text);
  }
  const log = await openToolLog({
    cwd: r.root,
    tool: "widget",
    kind,
    root: null,
    gitOptions: { env: r.env },
  });
  return runDoctor(log, {
    format: "widget-doctor/v1",
    tool: "widget",
    pieces: [],
    installedVersion: "2.0.0",
    skill: { text: SERVED, ...skill },
  });
}

describe("runDoctor: an installed SKILL.md against the served one", () => {
  it("reports no gap for a Kiro copy that matches", async () => {
    const doc = await doctor({ ".kiro/skills/widget/SKILL.md": SERVED });
    expect(doc.gaps).toEqual([]);
    expect(doc.exit).toBe(0);
    expect(doc.pieces).toEqual([
      { id: "kiro.skill.widget", file: ".kiro/skills/widget/SKILL.md", ok: true, kind: null },
    ]);
  });

  it("reports a Kiro copy that differs, with the fix, and does not exit 1", async () => {
    const doc = await doctor({
      ".kiro/skills/widget/SKILL.md": `${SERVED}\nAn older paragraph.\n`,
    });
    expect(doc.exit).toBe(0);
    expect(doc.gaps).toEqual([
      {
        id: "kiro.skill.widget",
        file: ".kiro/skills/widget/SKILL.md",
        kind: "skill-differs",
        message:
          ".kiro/skills/widget/SKILL.md: this SKILL.md differs from the one widget 2.0.0 serves; delete it and run widget init --setup to write the current one (a client that lists served skills needs no file)",
      },
    ]);
    expect(doc.pieces.find((p) => p.id === "kiro.skill.widget")).toMatchObject({
      ok: false,
      kind: "skill-differs",
    });
  });

  it("reports a Claude copy as redundant, whether or not it matches, and does not exit 1", async () => {
    for (const text of [SERVED, "# an older text\n"]) {
      const doc = await doctor(
        { ".claude/skills/widget/SKILL.md": text },
        { shipped: (t) => t === SERVED || t === "# an older text\n" },
      );
      expect(doc.exit).toBe(0);
      expect(doc.gaps).toEqual([
        {
          id: "claude.skill.widget",
          file: ".claude/skills/widget/SKILL.md",
          kind: "skill-redundant",
          message:
            ".claude/skills/widget/SKILL.md: widget 2.0.0 serves this skill through MCP and claude loads it, so the file is not needed; run widget init --setup to remove it",
        },
      ]);
    }
  });

  it("names --force for a redundant Claude copy someone edited", async () => {
    const doc = await doctor({ ".claude/skills/widget/SKILL.md": "# mine\n" });
    expect(doc.gaps[0]).toMatchObject({
      kind: "skill-redundant",
      message: expect.stringContaining("run widget init --setup --force claude.skill.widget"),
    });
  });

  it("asks nothing of a repository with no copy: the served skill is enough", async () => {
    const doc = await doctor({});
    expect(doc.gaps).toEqual([]);
    expect(doc.pieces).toEqual([]);
  });

  it("checks nothing without the tool's skill", async () => {
    const r = await createTempRepo({
      files: { "README.md": "x\n", ".claude/skills/widget/SKILL.md": "old\n" },
    });
    repos.push(r);
    const log = await openToolLog({
      cwd: r.root,
      tool: "widget",
      kind,
      root: null,
      gitOptions: { env: r.env },
    });
    const doc = await runDoctor(log, {
      format: "widget-doctor/v1",
      tool: "widget",
      pieces: [],
      installedVersion: "2.0.0",
    });
    expect(doc.gaps).toEqual([]);
  });

  it("reports a pointer line naming a SKILL.md that is not there, and no other line", async () => {
    const pointer = (s: string) => `Widgets are managed by widget: read ${s}.`;
    const lines = [
      pointer(".claude/skills/widget/SKILL.md"),
      pointer("skill://widget/SKILL.md"),
      pointer(".kiro/skills/widget/SKILL.md"),
      "Hand-written: read .claude/skills/widget/SKILL.md first.",
    ].join("\n");
    const doc = await doctor(
      { "AGENTS.md": `${lines}\n`, ".kiro/skills/widget/SKILL.md": SERVED },
      { pointer },
    );
    expect(doc.exit).toBe(0);
    expect(doc.gaps).toEqual([
      {
        id: "agents.skill.widget",
        file: "AGENTS.md",
        kind: "skill-pointer",
        message:
          "AGENTS.md: the widget pointer line names .claude/skills/widget/SKILL.md, which doesn't exist; run widget init --setup to point it at what exists (skill://widget/SKILL.md when no file is written)",
      },
    ]);
  });
});
