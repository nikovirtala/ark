import { isShippedSkill } from "@nikovirtala/ledger";
import { SKILL_MD } from "./skill.js";

/**
 * SHA-256 of each SKILL.md text an issues release before this one wrote with `issues init --skill` or
 * `--setup` (every release from 0.5.0 through 0.11.0 carried this one text). `issues init --setup`
 * removes a copy in a harness that loads the served skill only when its text is the current one or
 * one of these; an edited copy stays. No later release adds to the list: copies stopped being
 * written for that harness here.
 */
export const SHIPPED_SKILL_SHA256: readonly string[] = [
  "b4f5a4ca8d9395bd7b4966b22a47f0540f769c5c0e5479e414e7be57815cb051",
];

/** Whether `text` is a SKILL.md issues wrote. */
export const wroteSkill = (text: string): boolean =>
  isShippedSkill(text, SKILL_MD, SHIPPED_SKILL_SHA256);

/**
 * Every AGENTS.md pointer line an issues release wrote for a skill path, verified in the published
 * packages (`npm pack`, dist): 0.5.0 to 0.8.0 wrote the first, 0.9.0 to 0.11.0 the second (the
 * current one). `issues init --setup` rewrites a line equal to one of them that names a SKILL.md it
 * no longer writes; a hand-written line stays.
 */
export const SHIPPED_POINTERS = (skill: string): readonly string[] => [
  `Issues in this repository are tracked with issues: read ${skill} before starting, continuing or finishing work, and follow it.`,
  `Issues in this repository are tracked with issues: if your agent doesn't load skills, read ${skill} before starting, continuing or finishing work, and follow it.`,
];
