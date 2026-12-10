import { expect, it } from "vitest";
import {
  allSkillFileDirs,
  loadsServedSkills,
  requestedSkillDirs,
  retiredSkillCopies,
  servedSkillHarnesses,
  servedSkillUri,
  skillFileDirs,
  skillFileHarnesses,
} from "./setup-claude.js";

it("gives a SKILL.md only to a harness whose client doesn't load served skills", () => {
  expect(loadsServedSkills("claude")).toBe(true);
  expect(loadsServedSkills("kiro")).toBe(false);
  expect(skillFileHarnesses(["claude", "kiro"])).toEqual(["kiro"]);
  expect(skillFileHarnesses(["claude"])).toEqual([]);
  expect(skillFileHarnesses(["kiro"])).toEqual(["kiro"]);
  expect(skillFileDirs("adr", ["claude", "kiro"])).toEqual([".kiro/skills/adr"]);
  expect(skillFileDirs("adr", ["claude"])).toEqual([]);
});

it("retires the copies of the harnesses that load served skills, by piece id", () => {
  expect(servedSkillHarnesses(["claude", "kiro"])).toEqual(["claude"]);
  expect(retiredSkillCopies("adr", ["claude", "kiro"])).toEqual([
    { id: "claude.skill.adr", dir: ".claude/skills/adr" },
  ]);
  expect(retiredSkillCopies("adr", ["kiro"])).toEqual([]);
});

it("lets an explicit ask get the file for every harness", () => {
  expect(requestedSkillDirs("adr", ["claude", "kiro"])).toEqual([
    ".claude/skills/adr",
    ".kiro/skills/adr",
  ]);
});

it("lets doctor look in every harness directory whatever init writes", () => {
  expect(allSkillFileDirs("issues")).toEqual([".claude/skills/issues", ".kiro/skills/issues"]);
});

it("names the served skill by its URI", () => {
  expect(servedSkillUri("adr")).toBe("skill://adr/SKILL.md");
});
