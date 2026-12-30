import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Fixture } from "../test-support/ark-fixture.js";
import { expectParity, POLICIES, suiteRepo } from "../test-support/ark-transports.js";

// ARK-14, ARK-29 and ARK-30 with `mcp_can_decide` off: 28 tools, the same on both transports, and
// the decision tools answer with the reason that adr mcp gives.
describe("ark mcp with mcp_can_decide off", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  it("lists the same 28 tools and documents over stdio and HTTP", async () => {
    const { http } = await expectParity(fx, POLICIES.decideOff);
    const names = http.reads.tools.tools.map((t) => t.name);
    for (const gone of ["adr_accept", "adr_reject", "adr_deprecate", "adr_supersede"]) {
      expect(names).not.toContain(gone);
    }
    const [accept, reopen] = http.writes.refusals;
    expect(accept).toMatchObject({
      rpcError: -32602,
      message: expect.stringContaining(
        "adr_accept is not available: [policy] mcp_can_decide is false in docs/adr/adr.toml",
      ),
    });
    expect(reopen).toMatchObject({
      rpcError: -32602,
      message: expect.stringContaining("reopening is left to people"),
    });
  });
});
