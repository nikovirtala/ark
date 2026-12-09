import { expect, it } from "vitest";
import { allSkillFileDirs, skillFileDirs, skillFileHarnesses } from "./setup-claude.js";

it("gives every harness a SKILL.md for now, in one place", () => {
  expect(skillFileHarnesses(["claude", "kiro"])).toEqual(["claude", "kiro"]);
  expect(skillFileHarnesses(["kiro"])).toEqual(["kiro"]);
  expect(skillFileDirs("adr", ["claude", "kiro"])).toEqual([
    ".claude/skills/adr",
    ".kiro/skills/adr",
  ]);
});

it("lets doctor look in every harness directory whatever init writes", () => {
  expect(allSkillFileDirs("issues")).toEqual([".claude/skills/issues", ".kiro/skills/issues"]);
});
