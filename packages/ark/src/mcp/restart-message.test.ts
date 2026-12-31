import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import { connectKind } from "../test-support/ark-kind-servers.js";
import {
  ADR_CONFIG,
  ALICE,
  adrToml,
  connect,
  copyRepo,
  mcpError,
  structured,
} from "../test-support/ark-mcp.js";

// A message that tells the user to restart names the server that is running: `ark mcp` says
// `restart ark mcp`, and `adr mcp` and `issues mcp` keep the words of 0.12.0.
describe("what a message tells the user to restart", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo({
      adrConfig: adrToml({ mcp_can_decide: false }),
      issuesConfig: "[policy]\nmcp_can_close = false\n",
    });
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  it("is `ark mcp` for the decision and close tools that aren't listed, and the kind's own for its server", async () => {
    const repo = await copyRepo(fx.repo);
    try {
      const ark = await connect(repo, { env: ALICE });
      const adr = await connectKind("adr", repo, { env: ALICE });
      const issues = await connectKind("issues", repo, { env: ALICE });
      try {
        const accept = { name: "adr_accept", arguments: { id: fx.decision.proposed } };
        const close = { name: "issues_close", arguments: { id: fx.issue.open, reason: "r" } };
        expect((await mcpError(ark.client.callTool(accept))).message).toMatch(
          /and restart ark mcp$/,
        );
        expect((await mcpError(ark.client.callTool(close))).message).toMatch(
          /and restart ark mcp$/,
        );
        expect((await mcpError(adr.client.callTool(accept))).message).toMatch(
          /and restart adr mcp$/,
        );
        expect((await mcpError(issues.client.callTool(close))).message).toMatch(
          /and restart issues mcp$/,
        );
      } finally {
        await ark.close();
        await adr.close();
        await issues.close();
      }
    } finally {
      await repo.dispose();
    }
  });

  it("is `ark mcp` when mcp_can_decide is turned off while the server runs", async () => {
    const repo = await copyRepo(fx.repo);
    try {
      await writeFile(
        join(repo.root, ADR_CONFIG),
        adrToml({ accept_requires_human: false, mcp_can_decide: true }),
      );
      const ark = await connect(repo, { env: ALICE });
      const adr = await connectKind("adr", repo, { env: ALICE });
      try {
        await writeFile(join(repo.root, ADR_CONFIG), adrToml({ mcp_can_decide: false }));
        const call = { name: "adr_accept", arguments: { id: fx.decision.proposed } };
        const a = await ark.client.callTool(call);
        const b = await adr.client.callTool(call);
        expect(JSON.stringify(structured(a))).toContain("restart ark mcp to update its tool list");
        expect(JSON.stringify(structured(b))).toContain("restart adr mcp to update its tool list");
      } finally {
        await ark.close();
        await adr.close();
      }
    } finally {
      await repo.dispose();
    }
  });
});
