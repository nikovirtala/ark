/**
 * End to end: the BUILT `adr mcp`, spawned over real stdio, serves its skill through the MCP Skills
 * extension (SEP-2640): a v2 client lists it and reads it with the SDK's digest, size and
 * frontmatter checks, and the text equals what the built package's `init --skill` writes, which is
 * the source's `SKILL_MD`. A 1.x client (the 2025 era) reads the same text as an ordinary resource.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Client as V1Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport as V1Stdio } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pkg from "../../../package.json" with { type: "json" };
import { SKILL_MD } from "./skill.js";
import { CLI, cliRepo, requireBuilt, runAdr } from "./test-support/cli.js";
import { cliEnv } from "./test-support/decision-arbs.js";

const TIMEOUT = 120_000;
const URI = "skill://adr/SKILL.md";
const ENV = { ARK_ON_BEHALF_OF: "niko@example.com" };

describe("adr mcp serves its skill (built)", () => {
  let r: TempRepo;
  let built: string;
  const closers: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    r = await cliRepo({ "adr.toml": '[log]\nindex = "committed"\n' });
    const init = runAdr(r, ["init", "--skill", "--commit"]);
    expect(init.status, init.stderr).toBe(0);
    // The skill text of the built package: what its `init --skill` wrote, which is the text of the
    // sources too (the built package has no library entry to import it from).
    built = await readFile(join(r.root, ".claude/skills/adr/SKILL.md"), "utf8");
    expect(built).toBe(SKILL_MD);
  }, TIMEOUT);

  afterAll(async () => {
    await Promise.all(closers.map((close) => close()));
    await r?.dispose();
  });

  const params = () => ({
    command: process.execPath,
    args: [requireBuilt(CLI), "mcp"],
    cwd: r.root,
    env: cliEnv(r, ENV) as Record<string, string>,
  });

  it(
    "lists the skill and reads it, verified, at the version it started",
    async () => {
      const client = new Client({ name: "e2e-skills", version: "1.0.0" });
      await client.connect(new StdioClientTransport(params()));
      closers.push(() => client.close());
      expect(client.getServerVersion()).toMatchObject({ name: "adr", version: pkg.version });
      expect(client.getInstructions()).toContain(`(${URI})`);

      const skills = new SkillsClient(client);
      expect(skills.supported).toBe(true);
      const { skills: listed } = await skills.list();
      expect(listed.map((s) => s.uri)).toEqual([URI]);
      expect(listed[0]?.frontmatter.name).toBe("adr");

      const { skill } = await skills.get(URI);
      const file = await skills.read(skill);
      expect(file.verified).toBe(true);
      expect(file.text).toBe(built);

      // What `init --skill` wrote into the repository is the same text, byte for byte.
      const written = await readFile(join(r.root, ".claude/skills/adr/SKILL.md"));
      expect(Buffer.from(file.bytes).equals(written)).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "gives a 2025-era client the extension in the capabilities and the text as a resource",
    async () => {
      const transport = new V1Stdio({ ...params(), stderr: "ignore" });
      const client = new V1Client({ name: "e2e-legacy", version: "1.0.0" });
      await client.connect(transport);
      closers.push(() => client.close());
      expect(client.getServerVersion()).toMatchObject({ name: "adr", version: pkg.version });
      expect(client.getServerCapabilities()?.extensions).toHaveProperty(
        "io.modelcontextprotocol/skills",
      );
      const read = await client.readResource({ uri: URI });
      expect((read.contents[0] as { text: string }).text).toBe(built);
      // The skill is readable, not listed: the resources a client saw before are the same.
      expect((await client.listResources()).resources.map((x) => x.uri)).not.toContain(URI);
    },
    TIMEOUT,
  );
});
