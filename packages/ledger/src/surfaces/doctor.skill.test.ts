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

async function doctor(files: Record<string, string>) {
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
    skill: { text: SERVED },
  });
}

describe("runDoctor: an installed SKILL.md against the served one", () => {
  it("reports no gap for a copy that matches, in every harness directory", async () => {
    const doc = await doctor({
      ".claude/skills/widget/SKILL.md": SERVED,
      ".kiro/skills/widget/SKILL.md": SERVED,
    });
    expect(doc.gaps).toEqual([]);
    expect(doc.exit).toBe(0);
    expect(doc.pieces).toEqual([
      { id: "claude.skill.widget", file: ".claude/skills/widget/SKILL.md", ok: true, kind: null },
      { id: "kiro.skill.widget", file: ".kiro/skills/widget/SKILL.md", ok: true, kind: null },
    ]);
  });

  it("reports a copy that differs, with the fix, and does not exit 1", async () => {
    const doc = await doctor({
      ".claude/skills/widget/SKILL.md": SERVED,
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
});
