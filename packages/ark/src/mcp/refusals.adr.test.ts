import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Fixture } from "../test-support/ark-fixture.js";
import { ALICE } from "../test-support/ark-mcp.js";
import {
  ADR_COMBINATIONS,
  adrAnswers,
  adrDecisionSteps,
  adrScopeSteps,
  withAdr,
} from "../test-support/ark-refusal-cases.js";
import { refusalParity, suiteRepo } from "../test-support/ark-refusals.js";

// ARK-14, ARK-16 and ARK-17: every refusal that `adr mcp` makes under the four combinations of
// accept_requires_human and mcp_can_decide (and the defaults), `ark mcp` makes with the same
// reason: the same text as `adr mcp` gives on a copy of the same repository, and the answer the
// comparison of ark-package/1.2 expects of 0.12.0.
describe("ark mcp refuses what adr mcp refuses: the decision tools", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  it.each(ADR_COMBINATIONS)(
    "accepts, rejects, deprecates, supersedes, withdraws and edits under %s",
    async (_label, policy) => {
      const answers = adrAnswers(policy);
      await refusalParity(fx.repo, {
        kind: "adr",
        env: ALICE,
        prepare: withAdr(policy),
        steps: adrDecisionSteps(fx.decision, policy),
        tools: (names) => {
          const decide = names.includes("adr_accept");
          expect(decide).toBe(policy.mcp_can_decide ?? false);
          expect(names.filter((n) => n.startsWith("adr_")).length).toBe(
            answers.others === "ok" ? 15 : 11,
          );
        },
      });
    },
  );

  it.each(ADR_COMBINATIONS)(
    "rescopes accepted, deprecated, rejected and other people's decisions under %s",
    async (_label, policy) => {
      await refusalParity(fx.repo, {
        kind: "adr",
        env: ALICE,
        prepare: withAdr(policy),
        steps: adrScopeSteps(fx.decision, policy),
      });
    },
  );
});
