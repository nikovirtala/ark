import { afterAll, beforeAll, describe, it } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import { aliceProposals, checkPerson, GIT_PERSON, PEOPLE } from "../test-support/ark-owner.js";
import { withAdr } from "../test-support/ark-refusal-cases.js";
import { refusalParity } from "../test-support/ark-refusals.js";

// ARK-16: the own-proposal rule is a call check of the server, so `ark mcp` makes it as `adr mcp`
// does. An agent scopes, edits and withdraws only the proposals made for the person it acts for,
// unless `mcp_can_decide` is on: here it is off. Who an agent acts for, in every way
// `ARK_ON_BEHALF_OF` can say it.
describe("ark mcp: the own-proposal rule with mcp_can_decide = false", { timeout: 120_000 }, () => {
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
    await checkPerson(proposals.repo, proposals, false, env, kind);
  });

  it("lets an agent act on a proposal that a person made by hand, when it acts for that person", async () => {
    const id = fx.decision.proposed;
    const steps = [
      { call: "adr_scope", args: { id, set: ["lib/**"] }, expect: "ok" },
      { call: "adr_update_draft", args: { id, sections: { context: "x" } }, expect: "ok" },
      { call: "adr_withdraw", args: { id: fx.decision.merger, reason: "No." }, expect: "ok" },
    ] as const;
    await refusalParity(fx.repo, {
      kind: "adr",
      env: { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: GIT_PERSON },
      prepare: withAdr({ accept_requires_human: true, mcp_can_decide: false }),
      steps,
    });
  });
});
