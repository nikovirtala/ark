import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Fixture } from "../test-support/ark-fixture.js";
import { expectParity, POLICIES, suiteRepo } from "../test-support/ark-transports.js";

// ARK-14, ARK-29 and ARK-30 with `mcp_can_decide` and `mcp_can_close` off: 27 tools, the same on
// both transports, and `issues_close` answers with the reason that issues mcp gives.
describe("ark mcp with mcp_can_decide and mcp_can_close off", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  it("lists the same 27 tools and documents over stdio and HTTP", async () => {
    const { http } = await expectParity(fx, POLICIES.closeOff);
    expect(http.reads.tools.tools.map((t) => t.name)).not.toContain("issues_close");
    const closes = http.writes.writes.slice(4);
    for (const c of closes) {
      expect(c).toMatchObject({
        rpcError: -32602,
        message: expect.stringContaining(
          "issues_close is not available: [policy] mcp_can_close is false in docs/issues/issues.toml",
        ),
      });
    }
  });
});
