import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import {
  ALICE,
  connect,
  copyRepo,
  ISSUES_BIN,
  ISSUES_CONFIG,
  issuesToml,
  mcpError,
  runArkCli,
  structured,
  text,
} from "../test-support/ark-mcp.js";
import { settle } from "../test-support/ark-observe.js";

// ARK-48: with `mcp_can_close = false` or `close_requires_human = true`, an agent's close is refused
// on the command line and over MCP, and `verify` reports one that got in while the policy allowed it.
const REASON = "Every condition met.";
const POLICIES = [
  ["mcp_can_close = false", { mcp_can_close: false }],
  ["close_requires_human = true", { close_requires_human: true }],
] as const;

describe("an agent's close and the close policy", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });

  describe.each(POLICIES)("with %s", (_label, policy) => {
    it("refuses the close on `ark issues close`, on `issues close` and over `ark mcp`", async () => {
      const repo = await copyRepo(fx.repo);
      try {
        await writeFile(join(repo.root, ISSUES_CONFIG), issuesToml(policy));
        const id = fx.issue.open;
        const viaArk = runArkCli(repo, ["issues", "close", id, "--reason", REASON, "--json"], {
          env: ALICE,
        });
        const direct = runArkCli(repo, ["close", id, "--reason", REASON, "--json"], {
          env: ALICE,
          bin: ISSUES_BIN,
        });
        for (const r of [viaArk, direct]) {
          expect(r.status).toBe(1);
          expect(JSON.parse(r.stdout)).toMatchObject({
            ok: false,
            findings: [{ rule: "issue/agent-closed" }],
          });
        }
        // The refused event's file name is made up, as it is in every run.
        expect(settle(viaArk)).toBe(settle(direct));

        const c = await connect(repo, { env: ALICE });
        try {
          const call = c.client.callTool({
            name: "issues_close",
            arguments: { id, reason: REASON },
          });
          if ("mcp_can_close" in policy) {
            // Not listed: a call gets the reason, as a call of a tool that doesn't exist does.
            const err = await mcpError(call);
            expect(err.code).toBe(-32602);
            expect(err.message).toContain(
              "issues_close is not available: [policy] mcp_can_close is false",
            );
          } else {
            const r = await call;
            expect(r.isError).not.toBe(true);
            expect(structured(r)).toMatchObject({
              ok: false,
              findings: [{ rule: "issue/agent-closed" }],
            });
            expect(text(r)).toContain("issue/agent-closed");
          }
        } finally {
          await c.close();
        }
        // Nothing was written.
        const list = runArkCli(repo, ["issues", "show", id, "--json"], { env: ALICE });
        expect(JSON.parse(list.stdout)).toMatchObject({ issue: { state: "open" } });
      } finally {
        await repo.dispose();
      }
    });

    it("reports a close that an agent made while the policy allowed it, once it is turned on", async () => {
      const repo = await copyRepo(fx.repo);
      try {
        await writeFile(
          join(repo.root, ISSUES_CONFIG),
          issuesToml({ mcp_can_close: true, close_requires_human: false }),
        );
        const id = fx.issue.other;
        const c = await connect(repo, { env: ALICE });
        const closed = await c.client.callTool({
          name: "issues_close",
          arguments: { id, reason: REASON },
        });
        await c.close();
        expect(closed.isError).not.toBe(true);
        expect(structured(closed)).toMatchObject({ ok: true, issue: { id, state: "closed" } });

        // Still fine under the policy that allowed it.
        const before = runArkCli(repo, ["issues", "verify", "--json"]);
        expect(before.status, before.stdout).toBe(0);

        await writeFile(join(repo.root, ISSUES_CONFIG), issuesToml(policy));
        const viaArk = runArkCli(repo, ["issues", "verify", "--json"]);
        const direct = runArkCli(repo, ["verify", "--json"], { bin: ISSUES_BIN });
        expect(viaArk.status, viaArk.stdout).toBe(1);
        expect(JSON.parse(viaArk.stdout).findings).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ rule: "issue/agent-closed", subject: id }),
          ]),
        );
        expect(viaArk).toEqual(direct);
      } finally {
        await repo.dispose();
      }
    });
  });
});
