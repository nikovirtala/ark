import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import { connectKind } from "../test-support/ark-kind-servers.js";
import { ALICE, connect, copyRepo, ISSUES_CONFIG, issuesToml } from "../test-support/ark-mcp.js";
import { withIssues } from "../test-support/ark-refusal-cases.js";
import { type Expect, refusalParity } from "../test-support/ark-refusals.js";

// ARK-14 and ARK-17 for what changes while the server runs and what the config says wrongly: the
// tool list is fixed at start, and every call reads the policy again.
describe("ark mcp: issues' policies while it runs, and a config that is wrong", {
  timeout: 120_000,
}, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  const closing = (
    from: Parameters<typeof issuesToml>[0],
    to: Parameters<typeof issuesToml>[0],
    answer: Expect,
    says?: string,
  ) =>
    refusalParity(fx.repo, {
      kind: "issues",
      env: ALICE,
      prepare: withIssues(from),
      steps: [
        { write: ISSUES_CONFIG, content: issuesToml(to) },
        {
          call: "issues_close",
          args: { id: fx.issue.open, reason: "Every condition met." },
          expect: answer,
          ...(says === undefined ? {} : { says }),
        },
      ],
    });

  it("refuses a close once mcp_can_close is turned off", async () => {
    await closing(
      { mcp_can_close: true },
      { mcp_can_close: false },
      "refused",
      "issue/agent-closed",
    );
  });

  it("keeps issues_close unlisted once mcp_can_close is turned on", async () => {
    await closing(
      { mcp_can_close: false },
      { mcp_can_close: true },
      "rpc-error",
      "is not available: [policy] mcp_can_close is false",
    );
  });

  it("refuses a close once close_requires_human is turned on", async () => {
    await closing(
      { close_requires_human: false },
      { close_requires_human: true },
      "refused",
      "issue/agent-closed",
    );
  });

  it("lets a close through once close_requires_human is turned off", async () => {
    await closing({ close_requires_human: true }, { close_requires_human: false }, "ok");
  });

  it.each([
    ["close_requires_human", '[policy]\nauto_commit = true\nclose_requires_human = "yes"\n'],
    ["mcp_can_close", '[policy]\nauto_commit = true\nmcp_can_close = "yes"\n'],
  ])('fails to start, as issues mcp does, with %s = "yes"', async (key, content) => {
    const [a, b] = [await copyRepo(fx.repo), await copyRepo(fx.repo)];
    try {
      for (const r of [a, b]) await writeFile(join(r.root, ISSUES_CONFIG), content);
      const refuse = (p: Promise<{ close(): Promise<void> }>) =>
        p.then(
          (c) => c.close().then(() => "started"),
          (e: Error) => e.message,
        );
      const ark = await refuse(connect(a, { env: ALICE, transport: "memory" }));
      const own = await refuse(connectKind("issues", b, { env: ALICE }));
      expect(ark).toContain(key);
      expect(ark).toBe(own);
    } finally {
      await a.dispose();
      await b.dispose();
    }
  });

  it("warns on stderr, as issues mcp does, when close_requires_human refuses every close", async () => {
    const repo = await copyRepo(fx.repo);
    try {
      await writeFile(
        join(repo.root, ISSUES_CONFIG),
        issuesToml({ mcp_can_close: true, close_requires_human: true }),
      );
      const c = await connect(repo, { env: ALICE });
      expect(c.stderr()).toBe(
        "issues: warning: issues_close refuses agents while [policy] close_requires_human is true\n",
      );
      await c.close();
    } finally {
      await repo.dispose();
    }
  });
});
