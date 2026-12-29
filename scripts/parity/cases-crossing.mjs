// Every refusal that depends on who an agent acts for, crossed with the state of the record, for
// both tools, over MCP and on the command line. The fixture's decisions and issues were all made
// by the fixture's git identity, a person (parity@example.com), so an agent for that address acts
// for their proposer, and so does an agent with no ARK_ON_BEHALF_OF, which falls back to the git
// identity (ADR-0007). What each answer must be follows from ADR-0013 and ADR-0014:
//
// - adr over MCP: a proposal may be scoped, edited and withdrawn by an agent for its proposer, and
//   by any agent with mcp_can_decide; an accepted or deprecated decision may be rescoped only with
//   mcp_can_decide, whoever the agent acts for; and a write that the state machine forbids gets the
//   state machine's refusal whatever the policy (packages/ark/src/kinds/adr/mcp/policy.ts, the first three
//   lines of mcpWriteRefusal).
// - adr on the command line keeps no rule about the person; only accept_requires_human refuses an
//   agent, and the state machine everyone.
// - issues keeps no rule about the person either: its close policy is about agents, over MCP and on
//   the command line, and the state machine refuses a close of a closed issue to everyone.
import { add, Dialogue, NOBODY, policyEdits, run, serve } from "./cases-mcp-core.mjs";

/** The fixture's git identity: the person who made every decision and issue of the fixture. */
export const PROPOSER = "parity@example.com";

/** Who an agent acts for, and whether that is the proposer of the fixture's records. */
export const ACTORS = [
  ["an agent for the proposer", { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: PROPOSER }, true],
  [
    "another agent for the proposer, in capitals",
    { ARK_AGENT: "agent-b", ARK_ON_BEHALF_OF: "Parity@Example.COM" },
    true,
  ],
  [
    "an agent for another person",
    { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: "bob@example.com" },
    false,
  ],
  // No ARK_ON_BEHALF_OF: the git identity, which is the proposer.
  ["an agent for nobody", { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: undefined }, true],
  // Over MCP every write is an agent's; with neither variable it acts for the git identity too.
  ["no agent variables", NOBODY, true],
];

/** The records of each state in the fixture, by placeholder. */
export const DECISION_STATES = [
  ["proposed", "{fx.decision.proposed}"],
  ["accepted", "{fx.decision.base}"],
  ["deprecated", "{fx.decision.deprecated}"],
  ["superseded", "{fx.decision.v1}"],
  ["rejected", "{fx.decision.rejected}"],
  ["withdrawn", "{fx.decision.withdrawn}"],
];
export const ISSUE_STATES = [
  ["open", "{fx.issue.c1}"],
  ["in-progress", "{fx.issue.progress}"],
  ["blocked", "{fx.issue.blocked}"],
  ["closed", "{fx.issue.done}"],
];

/**
 * What adr_scope, adr_update_draft and adr_withdraw must answer, and the rule the answer names:
 * [expect, says] for each tool.
 */
export function adrOwnership(state, owner, decide) {
  const cannot = ["refused", "decision/mcp-cannot-decide"];
  const notDraft = ["refused", "decision/not-a-draft"];
  const illegal = ["refused", "transition/illegal"];
  if (state === "proposed") {
    const allowed = owner || decide ? ["ok", undefined] : cannot;
    return { adr_scope: allowed, adr_update_draft: allowed, adr_withdraw: allowed };
  }
  if (state === "accepted" || state === "deprecated") {
    return {
      adr_scope: decide ? ["ok", undefined] : cannot,
      adr_update_draft: notDraft,
      adr_withdraw: illegal,
    };
  }
  return { adr_scope: illegal, adr_update_draft: notDraft, adr_withdraw: illegal };
}

// ---- adr over MCP: person × state × mcp_can_decide ------------------------------------------------
for (const decide of [false, true]) {
  for (const [who, env, owner] of ACTORS) {
    const d = new Dialogue(`${who} scopes, edits and withdraws a decision in every state`);
    for (const [state, id] of DECISION_STATES) {
      const answers = adrOwnership(state, owner, decide);
      d.call("adr_scope", { id, set: ["lib/**"] }, ...answers.adr_scope);
      d.call(
        "adr_update_draft",
        { id, sections: { context: "Changed." } },
        ...answers.adr_update_draft,
      );
      d.call("adr_withdraw", { id, reason: "No." }, ...answers.adr_withdraw);
    }
    add({
      tool: "adr",
      title: `adr mcp: ${who}, every state, with mcp_can_decide = ${decide}`,
      steps: [
        ...policyEdits("adr", { mcp_can_decide: decide }),
        serve("adr", d, { env }),
        run("adr", ["verify"]),
      ],
    });
  }
}

// ---- adr on the command line: person × state × accept_requires_human ---------------------------------------
const CLI_ACTORS = [
  ...ACTORS.filter(([who]) => who !== "no agent variables"),
  ["a person", NOBODY, true],
];
for (const accept of [true, false]) {
  for (const [who, env] of CLI_ACTORS) {
    const steps = [];
    for (const [, id] of DECISION_STATES) {
      steps.push(run("adr", ["scope", id, "--set", "lib/**"], { env }));
      steps.push(run("adr", ["accept", id], { env }));
      steps.push(run("adr", ["withdraw", id, "--reason", "No."], { env }));
    }
    add({
      tool: "adr",
      title: `adr cli: ${who}, every state, with accept_requires_human = ${accept}`,
      steps: [
        ...policyEdits("adr", { accept_requires_human: accept }),
        ...steps,
        run("adr", ["verify"]),
      ],
    });
  }
}

// ---- issues over MCP and on the command line: actor × state × close policy --------------------------------
const CLOSE_POLICIES = [
  ["the defaults", {}],
  ["close_requires_human = true", { close_requires_human: true }],
  ["mcp_can_close = false", { mcp_can_close: false }],
];

/** What an agent's issues_close must answer for an issue in `state` under `policy`. */
export function issuesClose(state, policy) {
  if (policy.mcp_can_close === false) {
    return ["rpc-error", "is not available: [policy] mcp_can_close is false"];
  }
  if (state === "closed") return ["refused", "transition/illegal"];
  if (policy.close_requires_human === true) return ["refused", "issue/agent-closed"];
  return ["ok", undefined];
}

for (const [label, policy] of CLOSE_POLICIES) {
  for (const [who, env] of ACTORS) {
    const d = new Dialogue(`${who} closes an issue in every state`);
    for (const [state, id] of ISSUE_STATES) {
      d.call("issues_close", { id, reason: "Every condition met." }, ...issuesClose(state, policy));
    }
    add({
      tool: "issues",
      title: `issues mcp: ${who}, every state, under ${label}`,
      steps: [
        ...policyEdits("issues", policy),
        serve("issues", d, { env }),
        run("issues", ["verify"]),
      ],
    });
  }
  for (const [who, env] of CLI_ACTORS) {
    add({
      tool: "issues",
      title: `issues cli: ${who}, every state, under ${label}`,
      steps: [
        ...policyEdits("issues", policy),
        ...ISSUE_STATES.map(([, id]) =>
          run("issues", ["close", id, "--reason", "Every condition met."], { env }),
        ),
        run("issues", ["reopen", "{fx.issue.done}", "--reason", "Again."], { env }),
        run("issues", ["verify"]),
      ],
    });
  }
}
