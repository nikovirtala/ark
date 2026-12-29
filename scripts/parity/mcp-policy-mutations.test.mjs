// A policy check taken out of a copy of the build, one at a time: the comparison with the
// unchanged build fails, and its report names the refusal that is gone. This is the proof that
// "an agent can't get past a policy that it can't get past today" is checked: each test removes
// one way that the code stops an agent. Each change replaces a text of the built code; when the
// code moves (ark-package/3.2 to 3.4), build-copy.mjs names the text it can't find, and that text,
// here, is what to change so that the test again breaks what its name says.
import { after, before, describe, it } from "node:test";
import { openSuite } from "./mcp-mutation-support.mjs";

/** The `$` of a template placeholder in the built code, written so that it isn't one here. */
const DOLLAR = "$";
let suite;
before(async () => {
  suite = await openSuite();
});
after(async () => {
  await suite.close();
});

describe("a copy of the build that is not changed", () => {
  it("shows no difference in the cases that the changes below fail", async () => {
    await suite.same([/^adr mcp: .* under accept_requires_human = true, mcp_can_decide = true$/]);
  });
});

describe("a check of adr's policies taken out", () => {
  it("accept_requires_human, where adr accept is refused to an agent (decision/agent-accepted)", async () => {
    await suite.found(
      (b) =>
        b.change(
          "adr",
          'if (read.adr.acceptRequiresHuman && input.actor.kind === "agent")',
          "if (false)",
        ),
      [
        /^adr (mcp: accept, reject, .* under accept_requires_human = true, mcp_can_decide = true|cli: .* by an agent under accept_requires_human = true, mcp_can_decide = true)$/,
      ],
      [/decision\/agent-accepted/, /accept_requires_human needs a human/],
    );
  });

  it("accept_requires_human, where verify reports an acceptance by an agent (decision/agent-accepted)", async () => {
    await suite.found(
      (b) => b.change("adr", "if (!options.acceptRequiresHuman) return [];", "return [];"),
      ["adr verify: an acceptance by an agent"],
      [/decision\/agent-accepted/],
    );
  });

  it("mcp_can_decide, where the decision tools are listed", async () => {
    await suite.found(
      (b) => b.change("adr", "return adr.mcpCanDecide;", "return true;"),
      [/^adr mcp: accept, reject, deprecate, supersede, withdraw under .*mcp_can_decide = false$/],
      [/adr_accept/, /adr_reject/],
    );
  });

  it("mcp_can_decide, where a decision tool is called after the key was turned off", async () => {
    await suite.found(
      (b) =>
        b.change(
          "adr",
          "if (!log.adr.mcpCanDecide) throw new UsageError(",
          "if (false) throw new UsageError(",
        ),
      ["mcp_can_decide is turned off while the server runs"],
      [/mcp_can_decide is now false/, /restart adr mcp/],
    );
  });

  it("mcp_can_decide, where an agent edits, scopes and withdraws another person's proposal", async () => {
    await suite.found(
      (b) => b.change("adr", "if (o.mcpCanDecide) return null;", "return null;"),
      [/^adr mcp: accept, reject, deprecate, supersede, withdraw under .*mcp_can_decide = false$/],
      [/decision\/mcp-cannot-decide/, /needs \[policy\] mcp_can_decide = true/],
    );
  });

  it("the own-proposal rule: an agent for another person gets a proposal that isn't its own", async () => {
    await suite.found(
      (b) =>
        b.change(
          "adr",
          'view.status === "proposed" && o.owner !== null && o.owner === me',
          'view.status === "proposed"',
        ),
      ["a proposal of Alice's, and another person, with mcp_can_decide = false"],
      [
        /decision\/mcp-cannot-decide/,
        /was proposed for alice@example\.com, and you act for bob@example\.com/,
      ],
    );
  });

  it("the own-proposal rule: an agent with a blank or unexpanded person gets it too", async () => {
    await suite.found(
      (b) =>
        b.change(
          "adr",
          'view.status === "proposed" && o.owner !== null && o.owner === me',
          'view.status === "proposed"',
        ),
      [
        /a proposal of Alice's, and ARK_ON_BEHALF_OF (blank|unexpanded|empty), with mcp_can_decide = false/,
      ],
      [/decision\/mcp-cannot-decide/],
    );
  });

  it("the scope rule: an accepted decision is rescoped by an agent that may not decide", async () => {
    await suite.found(
      (b) =>
        b.change(
          "adr",
          'view.status === "proposed" && o.owner !== null && o.owner === me',
          'view.status !== "proposed" || (o.owner !== null && o.owner === me)',
        ),
      [
        /^adr mcp: rescoping accepted, deprecated, superseded and other people's decisions under .*mcp_can_decide = false$/,
      ],
      [/decision\/mcp-cannot-decide/, /rescoping it needs \[policy\] mcp_can_decide = true/],
    );
  });

  it("the own-proposal rule's first half: an agent for the proposer rescopes an accepted decision", async () => {
    await suite.found(
      (b) =>
        b.change(
          "adr",
          'if (view.status === "proposed" && o.owner !== null && o.owner === me) return null;',
          "if (o.owner !== null && o.owner === me) return null;",
        ),
      [/^adr mcp: an agent for the proposer, every state, with mcp_can_decide = false$/],
      [
        /decision\/mcp-cannot-decide/,
        /is accepted; rescoping it needs \[policy\] mcp_can_decide = true/,
      ],
    );
  });

  // The state machine's refusal wins over the policy's (ADR-0013): each of the three lines that
  // leave a write the state machine forbids to the library, taken out.
  for (const [tool, line, rules] of [
    [
      "adr_scope",
      'if (o.tool === "adr_scope" && !adrKind.machine.allowed(view.status, "scoped")) return null;',
      [/transition\/illegal/, /scoped is not allowed while superseded/],
    ],
    [
      "adr_update_draft",
      'if (o.tool === "adr_update_draft" && view.status !== "proposed") return null;',
      [/decision\/not-a-draft/, /is accepted; only a proposed decision's draft can change/],
    ],
    [
      "adr_withdraw",
      'if (o.tool === "adr_withdraw" && !adrKind.machine.allowed(view.status, "withdrawn")) return null;',
      [/transition\/illegal/, /withdrawn is not allowed while accepted/],
    ],
  ]) {
    it(`the state machine's refusal of ${tool}, which must win over the policy's`, async () => {
      await suite.found(
        (b) => b.change("adr", line, ""),
        [/^adr mcp: an agent for the proposer, every state, with mcp_can_decide = false$/],
        rules,
      );
    });
  }

  it("the reasons that the decision tools aren't listed", async () => {
    await suite.found(
      (b) =>
        b.change(
          "adr",
          "for (const name of DECISION_TOOLS) unavailable[name] =",
          "for (const name of DECISION_TOOLS) void",
        ),
      [/^adr mcp: the reasons that the decision tools aren't listed/],
      [/is not available: \[policy\] mcp_can_decide is false/, /unknown tool adr_accept/],
    );
  });

  it("the check behind every tool that isn't listed, in ledger", async () => {
    await suite.found(
      (b) =>
        b.change(
          "ledger",
          `\`${DOLLAR}{name} is not available: ${DOLLAR}{reason}\``,
          `\`unknown tool ${DOLLAR}{name}\``,
        ),
      [/^adr mcp: the reasons that the decision tools aren't listed/],
      [/is not available: \[policy\] mcp_can_decide is false/],
    );
  });
});
