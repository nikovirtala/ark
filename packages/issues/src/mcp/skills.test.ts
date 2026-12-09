import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ResultSchema } from "@modelcontextprotocol/sdk/types.js";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { SKILL_MD } from "../skill.js";
import { cliRepo } from "../test-support/cli.js";
import { serveIssuesMcp } from "./server.js";

const URI = "skill://issues/SKILL.md";
const repos: TempRepo[] = [];
const closes: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closes.splice(0)) await c();
  for (const r of repos.splice(0)) await r.dispose();
});

async function connect(version: string) {
  const r = await cliRepo();
  repos.push(r);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const served = serveIssuesMcp({
    cwd: r.root,
    root: null,
    env: { ...r.env, ARK_ON_BEHALF_OF: "niko@example.com" },
    version,
    stderr: { write: () => {} },
    transport: serverSide,
  });
  const client = new Client({ name: "skills-test", version: "1" });
  await client.connect(clientSide);
  closes.push(async () => {
    await client.close();
    await served;
  });
  return client;
}

describe("issues mcp skill", { timeout: 60_000 }, () => {
  it("serves the SKILL.md that init writes, byte for byte", async () => {
    const client = await connect("1.2.3");
    const read = await client.readResource({ uri: URI });
    expect((read.contents[0] as { text: string }).text).toBe(SKILL_MD);
    const got = (await client.request(
      { method: "skills/get", params: { uri: URI } },
      ResultSchema,
    )) as unknown as {
      skill: { resources: { uri: string; size: number; digest: string }[] };
    };
    const [file] = got.skill.resources;
    expect(file).toEqual({
      uri: URI,
      size: Buffer.byteLength(SKILL_MD),
      digest: `sha256:${createHash("sha256").update(SKILL_MD).digest("hex")}`,
    });
  });

  it("names the tool and its version, and points at the skill in the instructions", async () => {
    const client = await connect("1.2.3");
    expect(client.getServerVersion()).toEqual({ name: "issues", version: "1.2.3" });
    expect(client.getInstructions()).toMatch(
      / The agent skill issues \(skill:\/\/issues\/SKILL\.md\) /,
    );
    expect(client.getServerCapabilities()?.extensions).toHaveProperty(
      "io.modelcontextprotocol/skills",
    );
  });
});
