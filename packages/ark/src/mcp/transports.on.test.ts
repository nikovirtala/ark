import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Fixture } from "../test-support/ark-fixture.js";
import { expectParity, POLICIES, suiteRepo } from "../test-support/ark-transports.js";

// ARK-29 and ARK-30 with every policy on: 32 tools, the same over real stdio (the built
// `dist/ark.js mcp`) and over the SDK's Streamable HTTP handler (`createMcpHandler` mounting
// `createArkMcpServer`), and a tool's document the same byte for byte on both.
describe("ark mcp with every policy on", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  it("lists the same 32 tools, resources, prompts, skills and documents over stdio and HTTP", async () => {
    const { http } = await expectParity(fx, POLICIES.on);
    const { reads } = http;
    expect(reads.prompts.prompts.map((p) => p.name)).toEqual([
      "adr_draft_from_discussion",
      "issues_from_discussion",
      "issues_breakdown",
    ]);
    expect(reads.resources.resources.map((r) => r.uri)).toEqual([
      "adr://index",
      "issues://index",
      "issues://ready",
    ]);
    expect(reads.templates.resourceTemplates.map((t) => t.uriTemplate)).toEqual([
      "adr://decision/{id}",
      "issues://issue/{id}",
    ]);
    expect(reads.skills.skills?.map((s) => s.uri).sort()).toEqual([
      "skill://adr/SKILL.md",
      "skill://issues/SKILL.md",
    ]);
    expect(reads.instructions).toContain("(skill://adr/SKILL.md)");
    expect(reads.instructions).toContain("(skill://issues/SKILL.md)");
    expect(reads.instructions).toContain("managed by adr");
    expect(reads.instructions).toContain("tracked with issues");
    expect(reads.capabilities).toMatchObject({
      tools: { listChanged: false },
      resources: { listChanged: false },
      prompts: { listChanged: false },
    });
  });
});
