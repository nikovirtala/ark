// The names an agent gives itself, tool names that only an object's prototype has, and a reason
// that is only blanks. Each is a check that a rebuild could drop without any other case noticing.
//
// - ARK_AGENT must match ledger's agent name (packages/ledger/src/surfaces/actor.ts, `AGENT`:
//   a letter or digit, then up to 63 of letters, digits, `.`, `_`, ` ` and `-`). A bad one stops a
//   write on the command line (a config error, exit 2) and fails a write over MCP when the client
//   sends no usable name, so that ARK_AGENT is the one recorded. 64 characters pass.
// - ledger looks up the reason of a tool that isn't listed with Object.hasOwn, so that a name that
//   every object has (`constructor`, `__proto__`) is an unknown tool and not a reason made of a
//   function (packages/ledger/src/mcp/create.ts).
// - A reason of only blanks is no reason (packages/ledger/src/surfaces/write-plan.ts, checkReason).
import { add, Dialogue, run, serve } from "./cases-mcp-core.mjs";

const PERSON = "bob@example.com";
export const AGENT_NAMES = [
  ["a name with a slash", "bad/name", false],
  ["a name of 65 characters", `a${"b".repeat(64)}`, false],
  ["a name that starts with a dot", ".agent", false],
  ["a name of 64 characters, the longest there is", `a${"b".repeat(63)}`, true],
  ["a name of one character", "a", true],
];

const WRITE = {
  adr: [
    ["note", "{fx.decision.base}", "A note."],
    [
      "new",
      "Use Rust",
      "--section",
      "context=C.",
      "--section",
      "decision=D.",
      "--section",
      "scope=S.",
      "--section",
      "consequences=Q.",
    ],
  ],
  issues: [
    ["comment", "{fx.issue.leaf}", "A comment."],
    ["close", "{fx.issue.c1}", "--reason", "Every condition met."],
  ],
};
const MCP_WRITE = {
  adr: ["adr_note", { id: "{fx.decision.base}", text: "A note." }],
  issues: ["issues_comment", { id: "{fx.issue.leaf}", text: "A comment." }],
};

for (const [what, name, valid] of AGENT_NAMES) {
  const env = { ARK_AGENT: name, ARK_ON_BEHALF_OF: PERSON };
  for (const tool of ["adr", "issues"]) {
    add({
      tool,
      title: `${tool} cli: ARK_AGENT is ${what}`,
      steps: [
        ...WRITE[tool].map((args) => run(tool, args, { env })),
        ...WRITE[tool].slice(0, 1).map((args) => run(tool, [...args, "--json"], { env })),
      ],
    });
    // Over MCP ARK_AGENT is the name a write is recorded under when the client sends no usable one.
    for (const [client, label] of [
      [{ name: "", version: "1" }, "a client without a usable name"],
      [{ name: "claude-code", version: "1" }, "a client with a name"],
    ]) {
      const d = new Dialogue(`ARK_AGENT is ${what}, ${label}`, { client });
      const [tool_, args] = MCP_WRITE[tool];
      d.call(
        tool_,
        args,
        valid || client.name !== "" ? "ok" : "error",
        valid || client.name !== "" ? undefined : "must match",
      );
      add({
        tool,
        title: `${tool} mcp: ARK_AGENT is ${what}, ${label}`,
        steps: [serve(tool, d, { env })],
      });
    }
  }
}

// ---- names that only the prototype of an object has ----------------------------------------------------
for (const tool of ["adr", "issues"]) {
  const d = new Dialogue("tools named after the properties of every object");
  for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    d.call(name, {}, "rpc-error", `unknown tool ${name}`);
  }
  d.request("prompts/get", { name: "constructor" }, "rpc-error");
  d.request("resources/read", { uri: `${tool}://constructor` }, "rpc-error");
  add({
    tool,
    title: `${tool} mcp: tools named constructor and __proto__`,
    repos: ["fixture", "fixture-no-config"],
    steps: [serve(tool, d, { env: { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: PERSON } })],
  });
}

// ---- a reason that is only blanks, on the command line ---------------------------------------------------
for (const [who, env] of [
  ["an agent", { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: PERSON }],
  ["a person", { ARK_AGENT: undefined, ARK_ON_BEHALF_OF: undefined }],
]) {
  for (const json of [false, true]) {
    const flag = json ? ["--json"] : [];
    add({
      tool: "issues",
      title: `issues cli: a close by ${who} with a reason of only blanks${json ? ", --json" : ""}`,
      steps: [
        run("issues", ["close", "{fx.issue.c1}", "--reason", "   ", ...flag], { env }),
        run(
          "issues",
          ["close", "{fx.issue.c2}", "--resolution", "wontfix", "--reason", " \t ", ...flag],
          { env },
        ),
        run("issues", ["stop", "{fx.issue.progress}", "--reason", "  ", ...flag], { env }),
        run("issues", ["verify"]),
      ],
    });
    add({
      tool: "adr",
      title: `adr cli: a refusal by ${who} with a reason of only blanks${json ? ", --json" : ""}`,
      steps: [
        run("adr", ["reject", "{fx.decision.proposed}", "--reason", "   ", ...flag], { env }),
        run("adr", ["deprecate", "{fx.decision.v3}", "--reason", "  ", ...flag], { env }),
        run("adr", ["withdraw", "{fx.decision.merger}", "--reason", " ", ...flag], { env }),
      ],
    });
  }
}
