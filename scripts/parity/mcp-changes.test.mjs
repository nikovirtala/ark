// Changes of other kinds in a copy of the build, each of which the comparison must find and name:
// a word in a tool's description, an argument that became optional, an annotation, the order of the
// tools, a missing notice on stderr, a wrong person in an event, a resource's MIME type, and more.
// None of them is a policy (mcp-policy-mutations*.test.mjs has those); all of them are something a
// client or a log would notice, and a rebuild of adr and issues could change without anyone seeing
// it. Each change replaces a text of the built code; when the code moves (ark-package/3.2 to 3.4),
// build-copy.mjs names the text it can't find, and that text, here, is what to change.
import { after, before, describe, it } from "node:test";
import { openSuite, raw } from "./mcp-mutation-support.mjs";

/** The `$` of a template placeholder in the built code, written so that it isn't one here. */
const DOLLAR = "$";
let suite;
before(async () => {
  suite = await openSuite();
});
after(async () => {
  await suite.close();
});

describe("a change in what a client sees is found", () => {
  const lists = (tool) => [`${tool}: initialize and every list`];

  it("a word in a tool's description", async () => {
    await suite.different(
      (b) =>
        b.change(
          "adr",
          "Full-text search of the decision log",
          "Full text search of the decision log",
        ),
      lists("adr"),
      [
        /^-.*"description": "Full-text search of the decision log/m,
        /^\+.*"description": "Full text search of the decision log/m,
      ],
    );
  });

  it("an argument that became optional", async () => {
    await suite.different(
      (b) =>
        b.change("adr", `source: SOURCE\n\t\t\t}, ["query"]),`, "source: SOURCE\n\t\t\t}, []),"),
      lists("adr"),
      [/^-.*"query"$/m],
    );
  });

  it("a bound of a schema", async () => {
    await suite.different(
      (b) =>
        b.change(
          "adr",
          `maximum: 100\n\t\t\t\t},\n\t\t\t\tsource: SOURCE`,
          `maximum: 101\n\t\t\t\t},\n\t\t\t\tsource: SOURCE`,
        ),
      lists("adr"),
      [/^-.*"maximum": 100$/m, /^\+.*"maximum": 101$/m],
    );
  });

  it("an annotation", async () => {
    await suite.different(
      (b) =>
        b.change(
          "ledger",
          "const READ = {\n\treadOnlyHint: true,",
          "const READ = {\n\treadOnlyHint: false,",
        ),
      lists("issues"),
      [/^-.*"readOnlyHint": true$/m, /^\+.*"readOnlyHint": false$/m],
    );
  });

  it("the order of the tools", async () => {
    await suite.different(
      (b) =>
        b.change(
          "ledger",
          "[...tools.values()].map(listedTool)",
          "[...tools.values()].reverse().map(listedTool)",
        ),
      lists("issues"),
      [/^[-+].*"name": "issues_(search|scope)"$/m],
    );
  });

  it("a flag of the server's capabilities", async () => {
    await suite.different(
      (b) => b.change("ledger", "tools: { listChanged: false },", "tools: { listChanged: true },"),
      lists("adr"),
      [/^-.*"listChanged": false$/m, /^\+.*"listChanged": true$/m],
    );
  });

  it("a word of the server's instructions", async () => {
    await suite.different(
      (b) =>
        b.change(
          "issues",
          "Close an issue only when every Done when condition is met",
          "Close an issue just when every Done when condition is met",
        ),
      lists("issues"),
      [/^[-+].*Close an issue (only|just) when/m],
    );
  });

  it("the server's version", async () => {
    await suite.different(
      (b) =>
        b.change("adr", "...spec,\n\t\tversion: o.version,", '...spec,\n\t\tversion: "9.9.9",'),
      lists("adr"),
      [/^-.*"version": "<version of adr>"$/m, /^\+.*"version": "9\.9\.9"$/m],
    );
  });

  it("a resource's MIME type", async () => {
    await suite.different(
      (b) =>
        b.change("adr", 'mimeType: "text/markdown"', 'mimeType: "text/plain"', { every: true }),
      lists("adr"),
      [/^-.*"mimeType": "text\/markdown"$/m, /^\+.*"mimeType": "text\/plain"$/m],
    );
  });

  it("a word of a prompt's description", async () => {
    await suite.different(
      (b) =>
        b.change(
          "adr",
          "Turn the current discussion into a proposed architecture decision",
          "Turn the current discussion into a proposed architectural decision",
        ),
      lists("adr"),
      [/^[-+].*(architecture|architectural) decision/m],
    );
  });

  it("a word of a skill", async () => {
    await suite.different(
      (b) =>
        b.change(
          "adr",
          "5. Do not accept your own proposal.",
          "5. Never accept your own proposal.",
        ),
      ["adr: resources and skills"],
      [/^[-+].*(Do not|Never) accept your own proposal/m],
    );
  });

  it("the code of the error for a resource that isn't there", async () => {
    await suite.different(
      (b) =>
        b.change(
          "ledger",
          `ProtocolErrorCode.InvalidParams, \`resource not found: ${DOLLAR}{uri}\``,
          `ProtocolErrorCode.InternalError, \`resource not found: ${DOLLAR}{uri}\``,
        ),
      ["adr: resources and skills"],
      [/^-.*"code": -32602$/m, /^\+.*"code": -32603$/m],
    );
  });

  it("the order of keys of an answer", async () => {
    await suite.different(
      (b) =>
        b.change(
          "ledger",
          "\t\t}],\n\t\tstructuredContent: r.document\n\t};",
          "\t\t}],\n\t\tstructuredContent: r.document, isError: false\n\t};",
        ),
      ["adr: the read tools"],
      [/^\+.*"isError": false$/m],
    );
  });
});

describe("a change in what a client's calls do is found", () => {
  it("a missing notice on stderr", async () => {
    await suite.different(
      (b) =>
        b.change(
          "adr",
          raw`warnings.push("adr: warning: adr_accept refuses agents while [policy] accept_requires_human is true\n")`,
          "void 0",
        ),
      [/^adr mcp: accept, reject, .* under accept_requires_human = true, mcp_can_decide = true$/],
      [
        /^-\| adr: warning: adr_accept refuses agents while \[policy\] accept_requires_human is true$/m,
      ],
    );
  });

  it("a missing notice on stderr, of issues", async () => {
    await suite.different(
      (b) =>
        b.change(
          "issues",
          raw`"issues: warning: issues_close refuses agents while [policy] close_requires_human is true\n"`,
          "null",
        ),
      [/^issues mcp: close and reopen under mcp_can_close = true, close_requires_human = true$/],
      [
        /^-\| issues: warning: issues_close refuses agents while \[policy\] close_requires_human is true$/m,
      ],
    );
  });

  it("a wrong person in an event", async () => {
    await suite.different(
      (b) => b.change("ledger", "email: ctx.person.email,", 'email: "mallory@example.com",'),
      [
        /^adr mcp: a proposal of Alice's, and the same person and the same agent, with mcp_can_decide = false$/,
      ],
      [/^[-+].*alice@example\.com|^\+.*mallory@example\.com/m],
    );
  });

  it("a wrong agent in an event", async () => {
    await suite.different(
      (b) => b.change("ledger", "agent = safe;", 'agent = "someone-else";'),
      ["adr: a client with a name, no ARK_AGENT"],
      [/^\+.*agent: someone-else$/m],
    );
  });

  it("a word of an error", async () => {
    await suite.different(
      (b) =>
        b.change(
          "adr",
          `unknown template ${DOLLAR}{name}; adr_templates`,
          `unknown templates ${DOLLAR}{name}; adr_templates`,
        ),
      ["adr: prompts"],
      [/^[-+].*unknown templates? nosuch/m],
    );
  });
});
