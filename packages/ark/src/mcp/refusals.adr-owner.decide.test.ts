import { afterAll, beforeAll, describe, it } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import { aliceProposals, checkPerson, PEOPLE } from "../test-support/ark-owner.js";

// ARK-16: the own-proposal rule is a call check of the server, so `ark mcp` makes it as `adr mcp`
// does. An agent scopes, edits and withdraws only the proposals made for the person it acts for,
// unless `mcp_can_decide` is on: here it is on. Who an agent acts for, in every way
// `ARK_ON_BEHALF_OF` can say it.
describe("ark mcp: the own-proposal rule with mcp_can_decide = true", { timeout: 120_000 }, () => {
  let fx: Fixture;
  let proposals: Awaited<ReturnType<typeof aliceProposals>>;
  beforeAll(async () => {
    fx = await suiteRepo();
    proposals = await aliceProposals(fx);
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
    await proposals?.repo.dispose();
  });

  it.each(PEOPLE)("a proposal of Alice's, and %s", async (_who, env, kind) => {
    await checkPerson(proposals.repo, proposals, true, env, kind);
  });
});
