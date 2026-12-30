import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import { ALICE } from "../test-support/ark-mcp.js";
import {
  ISSUES_COMBINATIONS,
  issuesAnswers,
  issuesCloseSteps,
  withIssues,
} from "../test-support/ark-refusal-cases.js";
import { refusalParity, type Step } from "../test-support/ark-refusals.js";

// ARK-14, ARK-15, ARK-16 and ARK-17 for issues: an agent's close under the four combinations of
// mcp_can_close and close_requires_human (and the defaults), and `issues_reopen`, which is never a
// tool. `ark mcp` answers each as `issues mcp` does, with the same reason.
describe("ark mcp refuses what issues mcp refuses", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  it.each(ISSUES_COMBINATIONS)("closes and reopens under %s", async (_label, policy) => {
    const a = issuesAnswers(policy);
    await refusalParity(fx.repo, {
      kind: "issues",
      env: ALICE,
      prepare: withIssues(policy),
      steps: issuesCloseSteps(fx.issue, policy),
      tools: (names) => {
        expect(names.includes("issues_close")).toBe(policy.mcp_can_close ?? true);
        expect(names).not.toContain("issues_reopen");
        expect(a.close === "rpc-error").toBe(!names.includes("issues_close"));
      },
    });
  });

  it("answers `issues_reopen` with its reason whatever the policies and the config", async () => {
    const bare = await suiteRepo({ issuesConfig: null });
    try {
      const out = await refusalParity(bare.repo, {
        kind: "issues",
        env: ALICE,
        steps: [
          {
            call: "issues_reopen",
            args: { id: bare.issue.fourth, reason: "Again." },
            expect: "rpc-error",
            says: "reopening is left to people",
          },
          // With no config the defaults list issues_close, and it closes.
          {
            call: "issues_close",
            args: { id: bare.issue.open, reason: "Every condition met." },
            expect: "ok",
          },
        ],
      });
      expect(out).toHaveLength(2);
    } finally {
      await bare.repo.dispose();
    }
  });

  it("names the config file, or says there is none, when issues_close isn't listed", async () => {
    const close = (id: string, says: string): Step => ({
      call: "issues_close",
      args: { id, reason: "Every condition met." },
      expect: "rpc-error",
      says,
    });
    await refusalParity(fx.repo, {
      kind: "issues",
      env: ALICE,
      prepare: withIssues({ mcp_can_close: false }),
      steps: [
        close(
          fx.issue.open,
          "is not available: [policy] mcp_can_close is false in docs/issues/issues.toml",
        ),
      ],
    });
    // A config made for the case in a repository whose log has none: the reason names a file that exists.
    const bare = await suiteRepo({ issuesConfig: null });
    try {
      await refusalParity(bare.repo, {
        kind: "issues",
        env: ALICE,
        prepare: async (r) => {
          await writeFile(join(r.root, "issues.toml"), "[policy]\nmcp_can_close = false\n");
        },
        steps: [close(bare.issue.open, "mcp_can_close is false in issues.toml")],
      });
    } finally {
      await bare.repo.dispose();
    }
  });
});
