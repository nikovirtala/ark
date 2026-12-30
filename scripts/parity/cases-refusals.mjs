// What an agent is refused, over MCP and on the command line, under every combination of the
// policies of adr.toml and issues.toml that changes something. "An agent can't get past a policy
// that it can't get past today" (ark-package, ground rule 5) is checked here: every refusal is a
// call with the answer it must get, and every one of them is compared with 0.12.0's.
//
// Where the policies are read (so that this list is complete; cases-mcp.test.mjs checks it
// against the code): `[policy]` of adr.toml is read in packages/ark/src/kinds/adr/config.ts, which reads
// accept_requires_human, auto_commit and mcp_can_decide; that of issues.toml in
// packages/ark/src/kinds/issues/config.ts, which reads auto_commit, close_requires_human and mcp_can_close.
// auto_commit refuses nothing to an agent; it decides whether a write commits, and whether a tool
// refuses an incomplete draft (cases-mcp.mjs). The other four are the matrix below. Besides them
// an agent is refused by: the own-proposal rule and the scope rule (adr's policy.ts), the reason
// that an agent's close needs (issue/agent-reason-required), and the tools that have no tool
// (`issues_reopen`).
import {
  AGENT_ONLY,
  ALICE,
  ALICE_OTHER_AGENT,
  add,
  BOB,
  Dialogue,
  edit,
  NOBODY,
  policyEdits,
  printed,
  run,
  SECTIONS,
  serve,
} from "./cases-mcp-core.mjs";

/** The command line's sections for a new decision. */
const ADR_NEW = Object.entries(SECTIONS.adr).flatMap(([id, text]) => [
  "--section",
  `${id}=${text}`,
]);

/** The combinations of each tool's policies: [label, policy]; the first is what no key says. */
export const COMBINATIONS = {
  adr: [
    ["the defaults", {}],
    ...[true, false].flatMap((accept) =>
      [false, true].map((decide) => [
        `accept_requires_human = ${accept}, mcp_can_decide = ${decide}`,
        { accept_requires_human: accept, mcp_can_decide: decide },
      ]),
    ),
  ],
  issues: [
    ["the defaults", {}],
    ...[true, false].flatMap((close) =>
      [false, true].map((human) => [
        `mcp_can_close = ${close}, close_requires_human = ${human}`,
        { mcp_can_close: close, close_requires_human: human },
      ]),
    ),
  ],
};

/** What an agent's call gets under a combination: the answer each tool must give. */
export const adrAnswers = ({
  accept_requires_human: accept = true,
  mcp_can_decide: decide = false,
}) => ({
  decide,
  accept: !decide ? "rpc-error" : accept ? "refused" : "ok",
  others: !decide ? "rpc-error" : "ok",
  // Writes the own-proposal rule and the scope rule judge: another person's proposal, an accepted decision.
  rescope: decide ? "ok" : "refused",
  // The text each refusal holds: the rule of a refusal, or the reason that a tool isn't listed.
  acceptSays: !decide
    ? "is not available: [policy] mcp_can_decide is false"
    : accept
      ? "decision/agent-accepted"
      : undefined,
  othersSays: !decide ? "is not available: [policy] mcp_can_decide is false" : undefined,
  rescopeSays: decide ? undefined : "decision/mcp-cannot-decide",
  // `adr_update_draft` of a proposal of someone else's: refused unless deciding is allowed and
  // the proposal is still a proposal (accepting it first makes it something to refuse for another reason).
  update: decide && accept ? "ok" : "refused",
  updateSays: decide ? undefined : "decision/mcp-cannot-decide",
});

const flags = (json) => (json ? ["--json"] : []);

// ---- adr: over MCP --------------------------------------------------------------------------------
for (const [label, policy] of COMBINATIONS.adr) {
  const answers = adrAnswers(policy);
  const d = new Dialogue(`an agent under ${label}`);
  d.request("tools/list");
  d.call("adr_accept", { id: "{fx.decision.proposed}" }, answers.accept, answers.acceptSays);
  d.call(
    "adr_reject",
    { id: "{fx.decision.replacer}", reason: "No." },
    answers.others,
    answers.othersSays,
  );
  d.call(
    "adr_deprecate",
    { id: "{fx.decision.v3}", reason: "Old." },
    answers.others,
    answers.othersSays,
  );
  d.call(
    "adr_supersede",
    { id: "{fx.decision.base}", by: "{fx.decision.pairA}" },
    answers.others,
    answers.othersSays,
  );
  d.call(
    "adr_withdraw",
    { id: "{fx.decision.merger}", reason: "No." },
    answers.rescope,
    answers.rescopeSays,
  );
  d.call(
    "adr_update_draft",
    { id: "{fx.decision.proposed}", sections: { context: "x" } },
    answers.update,
    answers.updateSays,
  );
  add({
    tool: "adr",
    title: `adr mcp: accept, reject, deprecate, supersede, withdraw under ${label}`,
    steps: [...policyEdits("adr", policy), serve("adr", d, { env: ALICE }), run("adr", ["verify"])],
  });

  const r = new Dialogue(`an agent rescopes under ${label}`);
  r.call(
    "adr_scope",
    { id: "{fx.decision.pairB}", set: ["lib/**"] },
    answers.rescope,
    answers.rescopeSays,
  );
  r.call(
    "adr_scope",
    { id: "{fx.decision.pairA}", add: ["docs/**"] },
    answers.rescope,
    answers.rescopeSays,
  );
  r.call(
    "adr_scope",
    { id: "{fx.decision.deprecated}", set: ["src/**"] },
    answers.rescope,
    answers.rescopeSays,
  );
  r.call("adr_scope", { id: "{fx.decision.v1}", set: ["src/**"] }, "refused");
  r.call("adr_scope", { id: "{fx.decision.rejected}", set: ["src/**"] }, "refused");
  r.call(
    "adr_scope",
    { id: "{fx.decision.proposed}", set: ["src/**"] },
    answers.rescope,
    answers.rescopeSays,
  );
  r.call(
    "adr_scope",
    { id: "{fx.decision.merger}", remove: ["lib/**"] },
    answers.rescope,
    answers.rescopeSays,
  );
  add({
    tool: "adr",
    title: `adr mcp: rescoping accepted, deprecated, superseded and other people's decisions under ${label}`,
    steps: [...policyEdits("adr", policy), serve("adr", r, { env: ALICE }), run("adr", ["verify"])],
  });
}

// ---- adr: on the command line, with ARK_AGENT set and not set -------------------------------------------
for (const [label, policy] of COMBINATIONS.adr) {
  for (const [who, env] of [
    ["an agent", ALICE],
    ["a person", NOBODY],
    ["an agent for nobody", AGENT_ONLY],
  ]) {
    for (const json of [false, true]) {
      add({
        tool: "adr",
        title: `adr cli: accept, reject, supersede, deprecate, withdraw and scope by ${who} under ${label}${json ? ", --json" : ""}`,
        steps: [
          ...policyEdits("adr", policy),
          run("adr", ["accept", "{fx.decision.proposed}", ...flags(json)], { env }),
          run("adr", ["reject", "{fx.decision.replacer}", "--reason", "No.", ...flags(json)], {
            env,
          }),
          run("adr", ["deprecate", "{fx.decision.v3}", "--reason", "Old.", ...flags(json)], {
            env,
          }),
          run(
            "adr",
            ["supersede", "{fx.decision.base}", "--by", "{fx.decision.pairA}", ...flags(json)],
            {
              env,
            },
          ),
          run("adr", ["withdraw", "{fx.decision.merger}", "--reason", "No.", ...flags(json)], {
            env,
          }),
          run("adr", ["scope", "{fx.decision.pairB}", "--set", "lib/**", ...flags(json)], { env }),
          run("adr", ["verify", ...flags(json)], { env }),
        ],
      });
    }
  }
}

// ---- adr: the own-proposal rule ---------------------------------------------------------------------
// A proposal that Alice's agent made, and an agent that comes to scope, edit and withdraw it.
export const PEOPLE = [
  ["the same person and the same agent", ALICE, "owner"],
  ["the same person, another agent", ALICE_OTHER_AGENT, "owner"],
  [
    "the same person, with capitals in the address",
    { ...ALICE, ARK_ON_BEHALF_OF: "Alice@Example.COM" },
    "owner",
  ],
  ["another person", BOB, "other"],
  ["an agent for nobody (the git identity)", AGENT_ONLY, "other"],
  ["no ARK_AGENT and no ARK_ON_BEHALF_OF", NOBODY, "other"],
  ["ARK_ON_BEHALF_OF blank", { ...ALICE, ARK_ON_BEHALF_OF: "   " }, "other"],
  ["ARK_ON_BEHALF_OF empty", { ...ALICE, ARK_ON_BEHALF_OF: "" }, "other"],
  // The text of a placeholder that nobody filled in, as a harness leaves it in an environment.
  [
    "ARK_ON_BEHALF_OF unexpanded",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: that is the value
    { ...ALICE, ARK_ON_BEHALF_OF: "${ARK_ON_BEHALF_OF}" },
    "other",
  ],
  ["ARK_ON_BEHALF_OF not an address", { ...ALICE, ARK_ON_BEHALF_OF: "alice" }, "invalid"],
  [
    "ARK_ON_BEHALF_OF with two addresses",
    { ...ALICE, ARK_ON_BEHALF_OF: "a@example.com b@example.com" },
    "invalid",
  ],
  [
    "the git identity of the person who proposed",
    { ...ALICE, ARK_ON_BEHALF_OF: "parity@example.com" },
    "other",
  ],
];
for (const decide of [false, true]) {
  for (const [who, env, kind] of PEOPLE) {
    const allowed = kind === "owner" || decide;
    const answer = allowed ? "ok" : "refused";
    const says = allowed ? undefined : "decision/mcp-cannot-decide";
    const scope = new Dialogue(`${who} scopes and edits a proposal of Alice's`, {
      ...(kind === "invalid" ? { expectExit: true } : {}),
    });
    scope.call("adr_scope", { id: printed("one", "decision.id"), set: ["lib/**"] }, answer, says);
    scope.call(
      "adr_update_draft",
      { id: printed("one", "decision.id"), sections: { context: "Changed." } },
      answer,
      says,
    );
    scope.call("adr_withdraw", { id: printed("two", "decision.id"), reason: "No." }, answer, says);
    add({
      tool: "adr",
      title: `adr mcp: a proposal of Alice's, and ${who}, with mcp_can_decide = ${decide}`,
      steps: [
        ...policyEdits("adr", { accept_requires_human: true, mcp_can_decide: decide }),
        run("adr", ["new", "Use Rust", ...ADR_NEW, "--json"], { env: ALICE, keep: "one" }),
        run("adr", ["new", "Use Go", ...ADR_NEW, "--json"], { env: ALICE, keep: "two" }),
        serve("adr", scope, { env }),
        run("adr", ["verify"]),
      ],
    });
  }
}

// The same people on the command line, where adr keeps no rule of its own (ADR-0013): a person's
// proposal is scoped and withdrawn by whoever runs the command, and a bad ARK_ON_BEHALF_OF stops it.
for (const [who, env] of PEOPLE) {
  add({
    tool: "adr",
    title: `adr cli: a proposal of Alice's, and ${who}`,
    steps: [
      run("adr", ["new", "Use Rust", ...ADR_NEW, "--json"], { env: ALICE, keep: "one" }),
      run("adr", ["new", "Use Go", ...ADR_NEW, "--json"], { env: ALICE, keep: "two" }),
      run("adr", ["scope", printed("one", "decision.id"), "--set", "lib/**"], { env }),
      run("adr", ["note", printed("one", "decision.id"), "A note."], { env }),
      run("adr", ["withdraw", printed("two", "decision.id"), "--reason", "No."], { env }),
      run("adr", ["verify"]),
    ],
  });
}

// ---- adr: the reasons that a tool isn't listed, in a repository with and without a config --------------------
{
  const d = new Dialogue("every decision tool of a log under the default policies");
  d.request("tools/list");
  d.call("adr_accept", { id: "{fx.decision.proposed}" }, "rpc-error");
  d.call("adr_reject", { id: "{fx.decision.proposed}", reason: "No." }, "rpc-error");
  d.call("adr_deprecate", { id: "{fx.decision.base}", reason: "Old." }, "rpc-error");
  d.call("adr_supersede", { id: "{fx.decision.base}", by: "{fx.decision.pairA}" }, "rpc-error");
  d.call("adr_nosuch", {}, "rpc-error");
  add({
    tool: "adr",
    title: "adr mcp: the reasons that the decision tools aren't listed, with and without adr.toml",
    repos: ["fixture", "fixture-no-config", "fixture-index-committed", "fixture-shallow"],
    steps: [serve("adr", d, { env: ALICE })],
  });
}

// ---- adr: a policy that changes while the server runs -----------------------------------------------------
for (const [label, from, to, calls] of [
  [
    "mcp_can_decide is turned off",
    { accept_requires_human: false, mcp_can_decide: true },
    { accept_requires_human: false, mcp_can_decide: false },
    [
      ["adr_accept", { id: "{fx.decision.proposed}" }, "error", "mcp_can_decide is now false"],
      [
        "adr_reject",
        { id: "{fx.decision.replacer}", reason: "No." },
        "error",
        "mcp_can_decide is now false",
      ],
      [
        "adr_deprecate",
        { id: "{fx.decision.v3}", reason: "Old." },
        "error",
        "mcp_can_decide is now false",
      ],
      [
        "adr_supersede",
        { id: "{fx.decision.base}", by: "{fx.decision.pairA}" },
        "error",
        "mcp_can_decide is now false",
      ],
      [
        "adr_scope",
        { id: "{fx.decision.pairB}", set: ["lib/**"] },
        "refused",
        "decision/mcp-cannot-decide",
      ],
      ["adr_withdraw", { id: "{fx.decision.merger}" }, "refused", "decision/mcp-cannot-decide"],
    ],
  ],
  [
    "mcp_can_decide is turned on",
    { accept_requires_human: false, mcp_can_decide: false },
    { accept_requires_human: false, mcp_can_decide: true },
    [
      ["adr_accept", { id: "{fx.decision.proposed}" }, "rpc-error"],
      ["adr_reject", { id: "{fx.decision.replacer}", reason: "No." }, "rpc-error"],
      ["adr_scope", { id: "{fx.decision.pairB}", set: ["lib/**"] }, "ok"],
      ["adr_withdraw", { id: "{fx.decision.merger}" }, "ok"],
    ],
  ],
  [
    "accept_requires_human is turned on",
    { accept_requires_human: false, mcp_can_decide: true },
    { accept_requires_human: true, mcp_can_decide: true },
    [
      ["adr_accept", { id: "{fx.decision.proposed}" }, "refused", "decision/agent-accepted"],
      ["adr_reject", { id: "{fx.decision.replacer}", reason: "No." }, "ok"],
    ],
  ],
  [
    "accept_requires_human is turned off",
    { accept_requires_human: true, mcp_can_decide: true },
    { accept_requires_human: false, mcp_can_decide: true },
    [
      ["adr_accept", { id: "{fx.decision.proposed}" }, "ok"],
      ["adr_reject", { id: "{fx.decision.replacer}", reason: "No." }, "ok"],
    ],
  ],
]) {
  const d = new Dialogue(`an agent while ${label}`);
  d.request("tools/list");
  d.edit(
    "docs/adr/adr.toml",
    "auto_commit = true\naccept_requires_human = " +
      `${from.accept_requires_human}\nmcp_can_decide = ${from.mcp_can_decide}`,
    "auto_commit = true\naccept_requires_human = " +
      `${to.accept_requires_human}\nmcp_can_decide = ${to.mcp_can_decide}`,
  );
  for (const [name, args, expect, says] of calls) d.call(name, args, expect, says);
  add({
    tool: "adr",
    title: `adr mcp: ${label} while the server runs`,
    steps: [...policyEdits("adr", from), serve("adr", d, { env: ALICE }), run("adr", ["verify"])],
  });
}

// ---- adr: a policy that the config says wrongly --------------------------------------------------------------
for (const key of ["accept_requires_human", "mcp_can_decide", "auto_commit"]) {
  const d = new Dialogue(`${key} that isn't true or false`, { expectExit: true });
  d.request("tools/list");
  add({
    tool: "adr",
    title: `adr mcp: ${key} = "yes"`,
    steps: [
      key === "auto_commit"
        ? edit("adr", "auto_commit = true", 'auto_commit = "yes"')
        : edit("adr", "auto_commit = true", `auto_commit = true\n${key} = "yes"`),
      serve("adr", d, { env: ALICE }),
    ],
  });
}

// ---- issues: over MCP ------------------------------------------------------------------------------------------
/** What an agent's close gets under a combination, and what `issues_reopen` gets (never a tool). */
export const issuesAnswers = ({
  mcp_can_close: close = true,
  close_requires_human: human = false,
}) => ({
  listed: close,
  close: !close ? "rpc-error" : human ? "refused" : "ok",
  withoutReason: !close ? "rpc-error" : "refused",
  // What each answer says: the rule of the refusal, or the reason that the tool isn't listed.
  closeSays: !close
    ? "is not available: [policy] mcp_can_close is false"
    : human
      ? "issue/agent-closed"
      : undefined,
  withoutReasonSays: !close
    ? "is not available: [policy] mcp_can_close is false"
    : "issue/agent-reason-required",
  blankReasonSays: !close
    ? "is not available: [policy] mcp_can_close is false"
    : "--reason must not be empty",
  // A blank reason fails the tool's own check before the log's rule sees it.
  blankReason: !close ? "rpc-error" : "error",
});

for (const [label, policy] of COMBINATIONS.issues) {
  const answers = issuesAnswers(policy);
  const d = new Dialogue(`an agent under ${label}`);
  d.request("tools/list");
  d.call(
    "issues_close",
    { id: "{fx.issue.c1}", reason: "Every condition met." },
    answers.close,
    answers.closeSays,
  );
  d.call(
    "issues_close",
    { id: "{fx.issue.c2}", resolution: "wontfix", reason: "Not worth it." },
    answers.close,
    answers.closeSays,
  );
  d.call(
    "issues_close",
    { id: "{fx.issue.leaf}" },
    answers.withoutReason,
    answers.withoutReasonSays,
  );
  d.call(
    "issues_close",
    { id: "{fx.issue.leaf}", reason: "   " },
    answers.blankReason,
    answers.blankReasonSays,
  );
  d.call(
    "issues_reopen",
    { id: "{fx.issue.done}", reason: "Again." },
    "rpc-error",
    "reopening is left to people",
  );
  d.call("issues_comment", { id: "{fx.issue.done}", text: "Why it should be reopened." }, "ok");
  add({
    tool: "issues",
    title: `issues mcp: close and reopen under ${label}`,
    steps: [
      ...policyEdits("issues", policy),
      serve("issues", d, { env: ALICE }),
      run("issues", ["verify"]),
    ],
  });
}

// ---- issues: on the command line, with ARK_AGENT set and not set ------------------------------------------------
for (const [label, policy] of COMBINATIONS.issues) {
  for (const [who, env] of [
    ["an agent", ALICE],
    ["a person", NOBODY],
    ["an agent for nobody", AGENT_ONLY],
  ]) {
    for (const json of [false, true]) {
      add({
        tool: "issues",
        title: `issues cli: close and reopen by ${who} under ${label}${json ? ", --json" : ""}`,
        steps: [
          ...policyEdits("issues", policy),
          run(
            "issues",
            ["close", "{fx.issue.c1}", "--reason", "Every condition met.", ...flags(json)],
            {
              env,
            },
          ),
          run("issues", ["close", "{fx.issue.c2}", ...flags(json)], { env }),
          run(
            "issues",
            [
              "close",
              "{fx.issue.leaf}",
              "--resolution",
              "wontfix",
              "--reason",
              "No.",
              ...flags(json),
            ],
            { env },
          ),
          run("issues", ["reopen", "{fx.issue.done}", "--reason", "Again.", ...flags(json)], {
            env,
          }),
          run("issues", ["verify", ...flags(json)], { env }),
        ],
      });
    }
  }
}

// ---- issues: the reasons that a tool isn't listed, with and without a config -----------------------------------------
{
  const d = new Dialogue("the tools of a log under the default policies");
  d.request("tools/list");
  d.call(
    "issues_reopen",
    { id: "{fx.issue.done}", reason: "Again." },
    "rpc-error",
    "reopening is left to people",
  );
  d.call("issues_close", { id: "{fx.issue.c1}", reason: "Every condition met." }, "ok");
  add({
    tool: "issues",
    title: "issues mcp: issues_reopen, with and without issues.toml",
    repos: ["fixture", "fixture-no-config", "fixture-index-committed", "fixture-shallow"],
    steps: [serve("issues", d, { env: ALICE })],
  });
  const closed = new Dialogue(
    "issues_close where mcp_can_close is false, with and without issues.toml",
  );
  closed.call(
    "issues_close",
    { id: "{fx.issue.c1}", reason: "Every condition met." },
    "rpc-error",
    "is not available: [policy] mcp_can_close is false in",
  );
  add({
    tool: "issues",
    title: "issues mcp: issues_close with mcp_can_close = false",
    steps: [
      ...policyEdits("issues", { mcp_can_close: false }),
      serve("issues", closed, { env: ALICE }),
    ],
  });
  // The log has no config: a file made for the case, so that the reason names a file that exists.
  add({
    tool: "issues",
    title: "issues mcp: issues_close with mcp_can_close = false in a config made for the case",
    repos: ["fixture-no-config"],
    steps: [
      { write: "issues.toml", text: "[policy]\nmcp_can_close = false\n" },
      serve("issues", closed, { env: ALICE }),
    ],
  });
}

// ---- issues: a policy that changes while the server runs ------------------------------------------------------------
for (const [label, from, to, answer, says] of [
  [
    "mcp_can_close is turned off",
    { mcp_can_close: true },
    { mcp_can_close: false },
    "refused",
    "issue/agent-closed",
  ],
  [
    "mcp_can_close is turned on",
    { mcp_can_close: false },
    { mcp_can_close: true },
    "rpc-error",
    "is not available: [policy] mcp_can_close is false",
  ],
  [
    "close_requires_human is turned on",
    { close_requires_human: false },
    { close_requires_human: true },
    "refused",
    "issue/agent-closed",
  ],
  [
    "close_requires_human is turned off",
    { close_requires_human: true },
    { close_requires_human: false },
    "ok",
    undefined,
  ],
]) {
  const d = new Dialogue(`an agent while ${label}`);
  d.request("tools/list");
  const key = Object.keys(from)[0];
  d.edit("docs/issues/issues.toml", `${key} = ${from[key]}`, `${key} = ${to[key]}`);
  d.call("issues_close", { id: "{fx.issue.c1}", reason: "Every condition met." }, answer, says);
  add({
    tool: "issues",
    title: `issues mcp: ${label} while the server runs`,
    steps: [
      ...policyEdits("issues", from),
      serve("issues", d, { env: ALICE }),
      run("issues", ["verify"]),
    ],
  });
}

// ---- issues: a policy that the config says wrongly ----------------------------------------------------------------
for (const key of ["close_requires_human", "mcp_can_close"]) {
  const d = new Dialogue(`${key} that isn't true or false`, { expectExit: true });
  d.request("tools/list");
  add({
    tool: "issues",
    title: `issues mcp: ${key} = "yes"`,
    steps: [
      edit("issues", `${key} = ${key === "mcp_can_close" ? "true" : "false"}`, `${key} = "yes"`),
      serve("issues", d, { env: ALICE }),
    ],
  });
}

// ---- what `verify` reports of what an agent did before a policy was turned on -----------------------------
// ARK-48: a close that an agent made while the policy allowed it is reported once the policy forbids
// it, and so is an acceptance (ADR-0007).
for (const json of [false, true]) {
  const accepted = new Dialogue("an agent accepts while accept_requires_human is off");
  accepted.call("adr_accept", { id: "{fx.decision.proposed}" }, "ok");
  add({
    tool: "adr",
    title: `adr verify: an acceptance by an agent, then accept_requires_human is turned on${json ? ", --json" : ""}`,
    steps: [
      ...policyEdits("adr", { accept_requires_human: false, mcp_can_decide: true }),
      serve("adr", accepted, { env: ALICE }),
      edit("adr", "accept_requires_human = false", "accept_requires_human = true"),
      run("adr", ["verify", ...flags(json)]),
    ],
  });
  for (const [label, from, to] of [
    [
      "close_requires_human is turned on",
      "close_requires_human = false",
      "close_requires_human = true",
    ],
    ["mcp_can_close is turned off", "mcp_can_close = true", "mcp_can_close = false"],
  ]) {
    const closed = new Dialogue("an agent closes while the policy allows it");
    closed.call("issues_close", { id: "{fx.issue.c1}", reason: "Every condition met." }, "ok");
    add({
      tool: "issues",
      title: `issues verify: a close by an agent, then ${label}${json ? ", --json" : ""}`,
      steps: [
        serve("issues", closed, { env: ALICE }),
        edit("issues", from, to),
        run("issues", ["verify", ...flags(json)]),
      ],
    });
  }
}
