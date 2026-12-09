import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it } from "vitest";
import { InvalidArgumentError } from "../errors.js";
import { serveMcp } from "./serve.js";
import { skillUri } from "./skills.js";
import type { McpResource, McpServerSpec, McpSkill, McpTool } from "./types.js";

const SKILL_TEXT = `---
name: demo
description: Use when testing the skills extension.
---

# Demo

Call t_echo.
`;
const demo: McpSkill = { name: "demo", text: SKILL_TEXT };

const echo: McpTool = {
  name: "t_echo",
  description: "Echoes.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  run: async () => ({ document: {}, headers: [], text: "ok" }),
};
const index: McpResource = {
  uri: "t://index",
  name: "index",
  description: "All items.",
  mimeType: "text/markdown",
  read: async () => ({ header: null, text: "# Index\n" }),
};

const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((close) => close()));
});

async function connect(spec: Partial<McpServerSpec>): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const served = serveMcp(
    { name: "t", version: "1.2.3", tools: [echo], ...spec },
    { transport: serverSide, env: {}, stderr: { write: () => {} } },
  );
  const client = new Client({ name: "test-client", version: "9.9.9" });
  await client.connect(clientSide);
  open.push(async () => {
    await client.close();
    await served;
  });
  return client;
}

// The extension's methods are not in the 1.x SDK: raw requests, with the shapes the test reads.
interface Entry {
  readonly uri: string;
  readonly frontmatter: Record<string, unknown>;
  readonly resources: readonly { uri: string; digest: string; size: number }[];
}
const list = async (c: Client) =>
  (await c.request({ method: "skills/list", params: {} }, ResultSchema)) as unknown as {
    skills: Entry[];
  };
const get = async (c: Client, uri: string) =>
  (await c.request({ method: "skills/get", params: { uri } }, ResultSchema)) as unknown as {
    skill: Entry;
  };

describe("serveMcp skills", () => {
  it("declares the extension and the resources capability next to the tools", async () => {
    const client = await connect({ skills: [demo] });
    expect(client.getServerCapabilities()).toEqual({
      tools: { listChanged: false },
      resources: { listChanged: false },
      extensions: { "io.modelcontextprotocol/skills": { directoryRead: true } },
    });
  });

  it("changes nothing else for a client that ignores the extension", async () => {
    const without = await connect({ resources: [index] });
    const withSkill = await connect({ resources: [index], skills: [demo] });
    const { extensions, ...rest } = withSkill.getServerCapabilities() ?? {};
    expect(Object.keys(extensions ?? {})).toEqual(["io.modelcontextprotocol/skills"]);
    expect(rest).toEqual(without.getServerCapabilities());
    expect((await withSkill.listTools()).tools).toEqual((await without.listTools()).tools);
    expect((await withSkill.listResources()).resources).toEqual(
      (await without.listResources()).resources,
    );
    expect((await withSkill.listResourceTemplates()).resourceTemplates).toEqual(
      (await without.listResourceTemplates()).resourceTemplates,
    );
    expect((await without.getServerCapabilities())?.extensions).toBeUndefined();
  });

  it("serves no skill when the spec has none", async () => {
    const client = await connect({ resources: [index] });
    await expect(list(client)).rejects.toThrow();
  });

  it("lists the skill with its digest, size and frontmatter", async () => {
    const client = await connect({ skills: [demo] });
    const { skills } = await list(client);
    expect(skills).toHaveLength(1);
    const [skill] = skills;
    expect(skill?.uri).toBe(skillUri("demo"));
    expect(skill?.frontmatter).toEqual({
      name: "demo",
      description: "Use when testing the skills extension.",
    });
    expect(skill?.resources).toEqual([
      expect.objectContaining({
        uri: skillUri("demo"),
        size: Buffer.byteLength(SKILL_TEXT),
        digest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      }),
    ]);
    expect((await get(client, skillUri("demo"))).skill).toEqual(skill);
  });

  it("reads the skill's text byte for byte through resources/read", async () => {
    const client = await connect({ skills: [demo], resources: [index] });
    const r = await client.readResource({ uri: skillUri("demo") });
    expect(r.contents).toEqual([expect.objectContaining({ uri: skillUri("demo") })]);
    expect((r.contents[0] as { text: string }).text).toBe(SKILL_TEXT);
    // The tool's own resources still read as before.
    const own = await client.readResource({ uri: "t://index" });
    expect((own.contents[0] as { text: string }).text).toBe("# Index\n");
  });

  it("ends the instructions with the skill's name and URI", async () => {
    const client = await connect({ skills: [demo], instructions: "Use t." });
    expect(client.getInstructions()).toBe(
      "Use t. The agent skill demo (skill://demo/SKILL.md) says when to use these tools; read it with resources/read if your client doesn't list skills.",
    );
    const plain = await connect({ instructions: "Use t." });
    expect(plain.getInstructions()).toBe("Use t.");
  });

  it("names the tool and its version in the server info", async () => {
    const client = await connect({ skills: [demo] });
    expect(client.getServerVersion()).toEqual({ name: "t", version: "1.2.3" });
  });

  it.each([
    ["a bad name", [{ name: "Demo", text: SKILL_TEXT }], /skill name "Demo" is invalid/],
    ["a repeated name", [demo, demo], /skill demo is defined twice/],
  ])("refuses %s at startup", async (_what, skills, message) => {
    await expect(
      serveMcp(
        { name: "t", version: "1", tools: [], skills },
        { transport: InMemoryTransport.createLinkedPair()[1] },
      ),
    ).rejects.toThrow(message);
  });

  it("refuses a SKILL.md whose frontmatter name differs from the skill's name", async () => {
    const [, serverSide] = InMemoryTransport.createLinkedPair();
    const err = await serveMcp(
      { name: "t", version: "1", tools: [], skills: [{ name: "other", text: SKILL_TEXT }] },
      { transport: serverSide },
    ).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(InvalidArgumentError);
  });
});
