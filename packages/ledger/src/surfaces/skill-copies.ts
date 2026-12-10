import { createHash } from "node:crypto";
import {
  type Harness,
  requestedSkillDirs,
  retiredSkillCopies,
  servedSkillUri,
  skillFileDirs,
} from "./setup-claude.js";
import type { ToolInitOptions } from "./tool-init.js";

/**
 * Whether `text` is a SKILL.md some release of the tool wrote: the current `text` or one whose
 * SHA-256 is in `shipped`, the texts earlier releases carried. Init removes only such copies; an
 * edited one stays.
 */
export function isShippedSkill(text: string, current: string, shipped: readonly string[]): boolean {
  return text === current || shipped.includes(createHash("sha256").update(text).digest("hex"));
}

/**
 * The `skill` option of `<tool> init --setup`. Without `requested` (`--skill`), a SKILL.md goes
 * to the harnesses whose client doesn't load served skills, and the copies earlier releases wrote
 * for the others are retired. With `requested`, the file is written where asked: `dir`
 * (`--skill-dir`) or every chosen harness's directory, besides the files harnesses need; nothing
 * is retired, since the copy was asked for. The AGENTS.md pointer names the first file, or the
 * served skill's URI when there is none.
 */
export function setupSkillOption(o: {
  readonly tool: string;
  readonly version: string;
  readonly harnesses: readonly Harness[];
  readonly requested: boolean;
  readonly dir: string | null;
  readonly shipped: (text: string) => boolean;
  /** Every pointer wording a release wrote, for a skill path. */
  readonly pointers?: (skill: string) => readonly string[];
}): NonNullable<ToolInitOptions["skill"]> {
  const needed = skillFileDirs(o.tool, o.harnesses);
  const asked = o.dir === null ? requestedSkillDirs(o.tool, o.harnesses) : [o.dir];
  const dirs = o.requested ? [...new Set([...asked, ...needed])] : needed;
  return {
    dirs,
    version: o.version,
    served: servedSkillUri(o.tool),
    ...(o.requested
      ? {}
      : {
          retire: {
            copies: retiredSkillCopies(o.tool, o.harnesses),
            owns: o.shipped,
            ...(o.pointers === undefined ? {} : { pointers: o.pointers }),
          },
        }),
  };
}
