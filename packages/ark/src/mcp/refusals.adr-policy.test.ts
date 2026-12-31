import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import { connectKind } from "../test-support/ark-kind-servers.js";
import { ADR_CONFIG, ALICE, adrToml, connect, copyRepo } from "../test-support/ark-mcp.js";
import { withAdr } from "../test-support/ark-refusal-cases.js";
import { type Expect, refusalParity, type Step } from "../test-support/ark-refusals.js";

// ARK-14, ARK-16 and ARK-17 for what changes while the server runs and what the config says wrongly:
// the tool list is fixed at start, and every call reads the policy again.
const NOW_FALSE = "mcp_can_decide is now false";

describe("ark mcp: adr's policies while it runs, and a config that is wrong", {
  timeout: 120_000,
}, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  const change = (to: Parameters<typeof adrToml>[0]): Step => ({
    write: ADR_CONFIG,
    content: adrToml(to),
  });
  const call = (
    name: string,
    args: Record<string, unknown>,
    expectation: Expect,
    says?: string,
  ): Step => ({
    call: name,
    args,
    expect: expectation,
    ...(says === undefined ? {} : { says }),
  });

  it("refuses the decision tools and the scope of other people's decisions once mcp_can_decide is turned off", async () => {
    const d = fx.decision;
    await refusalParity(fx.repo, {
      kind: "adr",
      env: ALICE,
      prepare: withAdr({ accept_requires_human: false, mcp_can_decide: true }),
      steps: [
        change({ accept_requires_human: false, mcp_can_decide: false }),
        call("adr_accept", { id: d.proposed }, "error", NOW_FALSE),
        call("adr_reject", { id: d.replacer, reason: "No." }, "error", NOW_FALSE),
        call("adr_deprecate", { id: d.v3, reason: "Old." }, "error", NOW_FALSE),
        call("adr_supersede", { id: d.base, by: d.pairA }, "error", NOW_FALSE),
        call(
          "adr_scope",
          { id: d.pairB, set: ["lib/**"] },
          "refused",
          "decision/mcp-cannot-decide",
        ),
        call("adr_withdraw", { id: d.merger }, "refused", "decision/mcp-cannot-decide"),
      ],
    });
  });

  it("keeps the decision tools unlisted once mcp_can_decide is turned on, and lets the writes through", async () => {
    const d = fx.decision;
    await refusalParity(fx.repo, {
      kind: "adr",
      env: ALICE,
      prepare: withAdr({ accept_requires_human: false, mcp_can_decide: false }),
      steps: [
        change({ accept_requires_human: false, mcp_can_decide: true }),
        call("adr_accept", { id: d.proposed }, "rpc-error"),
        call("adr_reject", { id: d.replacer, reason: "No." }, "rpc-error"),
        call("adr_scope", { id: d.pairB, set: ["lib/**"] }, "ok"),
        call("adr_withdraw", { id: d.merger }, "ok"),
      ],
    });
  });

  it("refuses an agent's acceptance once accept_requires_human is turned on", async () => {
    const d = fx.decision;
    await refusalParity(fx.repo, {
      kind: "adr",
      env: ALICE,
      prepare: withAdr({ accept_requires_human: false, mcp_can_decide: true }),
      steps: [
        change({ accept_requires_human: true, mcp_can_decide: true }),
        call("adr_accept", { id: d.proposed }, "refused", "decision/agent-accepted"),
        call("adr_reject", { id: d.replacer, reason: "No." }, "ok"),
      ],
    });
  });

  it("lets an agent accept once accept_requires_human is turned off", async () => {
    const d = fx.decision;
    await refusalParity(fx.repo, {
      kind: "adr",
      env: ALICE,
      prepare: withAdr({ accept_requires_human: true, mcp_can_decide: true }),
      steps: [
        change({ accept_requires_human: false, mcp_can_decide: true }),
        call("adr_accept", { id: d.proposed }, "ok"),
        call("adr_reject", { id: d.replacer, reason: "No." }, "ok"),
      ],
    });
  });

  it("gives the reason that names the config, or says there is none, when the decision tools aren't listed", async () => {
    const d = fx.decision;
    const steps = [
      call(
        "adr_accept",
        { id: d.proposed },
        "rpc-error",
        "is not available: [policy] mcp_can_decide is false in",
      ),
      call("adr_reject", { id: d.proposed, reason: "No." }, "rpc-error"),
      call("adr_deprecate", { id: d.base, reason: "Old." }, "rpc-error"),
      call("adr_supersede", { id: d.base, by: d.pairA }, "rpc-error"),
      call("adr_nosuch", {}, "rpc-error", "unknown tool adr_nosuch"),
    ];
    await refusalParity(fx.repo, {
      kind: "adr",
      env: ALICE,
      prepare: withAdr({}),
      steps,
    });
    // With no adr.toml at all: the log is found from its events, and the reason says so.
    const bare = await suiteRepo({ adrConfig: null });
    try {
      const out = await refusalParity(bare.repo, {
        kind: "adr",
        env: ALICE,
        steps: [
          call(
            "adr_accept",
            { id: bare.decision.proposed },
            "rpc-error",
            "mcp_can_decide is false in adr.toml (not present)",
          ),
        ],
      });
      expect(out).toHaveLength(1);
    } finally {
      await bare.repo.dispose();
    }
  });

  it.each([
    ["accept_requires_human", '[policy]\nauto_commit = true\naccept_requires_human = "yes"\n'],
    ["mcp_can_decide", '[policy]\nauto_commit = true\nmcp_can_decide = "yes"\n'],
    ["auto_commit", '[policy]\nauto_commit = "yes"\n'],
  ])('fails to start, as adr mcp does, with %s = "yes"', async (key, content) => {
    const [a, b] = [await copyRepo(fx.repo), await copyRepo(fx.repo)];
    try {
      for (const r of [a, b]) await writeFile(join(r.root, ADR_CONFIG), content);
      const refuse = (p: Promise<{ close(): Promise<void> }>) =>
        p.then(
          (c) => c.close().then(() => "started"),
          (e: Error) => e.message,
        );
      const ark = await refuse(connect(a, { env: ALICE, transport: "memory" }));
      const own = await refuse(connectKind("adr", b, { env: ALICE }));
      expect(ark).toContain(key);
      expect(ark).toBe(own);
    } finally {
      await a.dispose();
      await b.dispose();
    }
  });
});
