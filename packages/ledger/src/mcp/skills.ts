import { memorySkillFiles, SkillCatalog } from "@modelcontextprotocol/server/ext/skills";
import { InvalidArgumentError } from "../errors.js";
import type { McpResource, McpSkill } from "./types.js";

/**
 * How long a client may reuse an answer to `skills/list`, `skills/get` and a skill file read, and
 * who may share it. A skill's text is the same for every caller and holds no data, so the answer
 * is public.
 */
export const SKILLS_CACHE_HINT = { ttlMs: 300_000, cacheScope: "public" } as const;

const SKILL_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** The URI a skill's SKILL.md is served at, and readable at with `resources/read`. */
export function skillUri(name: string): string {
  return `skill://${name}/SKILL.md`;
}

/**
 * The sentence the server's instructions end with when it serves skills: it names each skill and
 * its URI, so a client without the Skills extension can still read it as an ordinary resource.
 */
export function skillInstructions(skills: readonly McpSkill[]): string {
  const served = skills.map((s) => `${s.name} (${skillUri(s.name)})`).join(", ");
  return `The agent skill ${served} says when to use these tools; read it with resources/read if your client doesn't list skills.`;
}

/** Checks the skills of a spec: a bad name or a name served twice is a bug in the tool. */
export function checkSkills(server: string, skills: readonly McpSkill[]): void {
  const seen = new Set<string>();
  for (const { name } of skills) {
    if (!SKILL_NAME.test(name)) {
      throw new InvalidArgumentError(`${server}: skill name ${JSON.stringify(name)} is invalid`);
    }
    if (seen.has(name)) throw new InvalidArgumentError(`${server}: skill ${name} is defined twice`);
    seen.add(name);
  }
}

/**
 * The catalog of a spec's skills, built from the same text the tool's `init` writes. It is
 * strict: a SKILL.md whose frontmatter name differs from its skill's name, or that the extension
 * can't serve, stops the server at startup instead of dropping the skill.
 */
export function skillCatalog(skills: readonly McpSkill[]): Promise<SkillCatalog> {
  const files: Record<string, string> = {};
  for (const s of skills) files[`${s.name}/SKILL.md`] = s.text;
  return SkillCatalog.load(memorySkillFiles(files), { cacheHint: SKILLS_CACHE_HINT, strict: true });
}

/**
 * The skills' SKILL.md files as ordinary resources, named and described from their frontmatter.
 * The SDK's own resource handlers give way to the server's, which answer every `resources/read`,
 * so a client without the extension reads `skill://<name>/SKILL.md` like any resource. They are
 * not added to `resources/list`, which stays what it was without skills.
 */
export function skillResources(
  skills: readonly McpSkill[],
  catalog: SkillCatalog,
): readonly McpResource[] {
  return skills.map((s) => {
    const front = catalog.entries.find((e) => e.uri === skillUri(s.name))?.frontmatter;
    return {
      uri: skillUri(s.name),
      name: s.name,
      description: typeof front?.description === "string" ? front.description : s.name,
      mimeType: "text/markdown",
      read: async () => ({ header: null, text: s.text }),
    };
  });
}
