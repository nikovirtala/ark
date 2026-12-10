import { isShippedSkill } from "@nikovirtala/ledger";
import { SKILL_MD } from "./skill.js";

/**
 * SHA-256 of each SKILL.md text an adr release before this one wrote with `adr init --skill` or
 * `--setup` (every release from 0.4.0 through 0.11.0 carried this one text). `adr init --setup`
 * removes a copy in a harness that loads the served skill only when its text is the current one or
 * one of these; an edited copy stays. No later release adds to the list: copies stopped being
 * written for that harness here.
 */
export const SHIPPED_SKILL_SHA256: readonly string[] = [
  "cc207219c03725388ec1bc73fa185e1cab5defd57ff67e438edb2f95c5cf27d8",
];

/** Whether `text` is a SKILL.md adr wrote. */
export const wroteSkill = (text: string): boolean =>
  isShippedSkill(text, SKILL_MD, SHIPPED_SKILL_SHA256);

/**
 * Every AGENTS.md pointer line an adr release wrote for a skill path, verified in the published
 * packages (`npm pack`, dist): 0.4.0 to 0.8.0 wrote the first, 0.9.0 to 0.11.0 the second (the
 * current one). `adr init --setup` rewrites a line equal to one of them that names a SKILL.md it no
 * longer writes; a hand-written line stays.
 */
export const SHIPPED_POINTERS = (skill: string): readonly string[] => [
  `Architecture decisions in this repository are managed by adr: read ${skill} before changing architecture, and follow it.`,
  `Architecture decisions in this repository are managed by adr: if your agent doesn't load skills, read ${skill} before changing architecture, and follow it.`,
];
