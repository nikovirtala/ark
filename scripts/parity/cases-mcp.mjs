// What a client of `adr mcp` and `issues mcp` sees, and what its calls do: initialize, the lists,
// prompts, resources, skills, the clients that name themselves in every way, the protocol
// revisions that clients send, and a call of every tool with each of its optional arguments. What
// an agent is refused is in cases-refusals.mjs.
//
// Every call says what it expects (`ok`, `refused`, `error`, `rpc-error`), and a run in which the
// answer is another fails on both sides: a case can't go on passing after it stopped testing the
// call it names (mcp-client.mjs).
import {
  add,
  Dialogue,
  edit,
  LATEST,
  PROTOCOL_PREVIOUS,
  PROTOCOL_STATELESS,
  policyEdits,
  SECTIONS,
  serve,
} from "./cases-mcp-core.mjs";

const TOOLS = ["adr", "issues"];

/** The policies with every tool listed and nothing refused for being an agent. */
export const OPEN = {
  adr: { accept_requires_human: false, mcp_can_decide: true },
  issues: { mcp_can_close: true, close_requires_human: false },
};

// ---- the handshake and the lists --------------------------------------------------------------
for (const tool of TOOLS) {
  const d = new Dialogue("initialize and every list");
  d.request("tools/list");
  d.request("prompts/list");
  d.request("resources/list");
  d.request("resources/templates/list");
  d.request("skills/list");
  d.request("ping");
  add({
    tool,
    title: `${tool}: initialize and every list`,
    repos: ["fixture", "fixture-no-config", "fixture-shallow", "empty", "empty-unborn", "ark"],
    steps: [serve(tool, d)],
  });

  // Every policy open: the lists of a server that offers every tool.
  const open = new Dialogue("initialize and tools/list, every policy open");
  open.request("tools/list");
  open.request("prompts/list");
  add({
    tool,
    title: `${tool}: the lists with every policy open`,
    steps: [...policyEdits(tool, OPEN[tool]), serve(tool, open)],
  });

  // A request that no method answers, one before `initialize`, and the root given on the line.
  const odd = new Dialogue("methods that aren't there");
  odd.request("nosuch/method", undefined, "rpc-error");
  odd.request("completion/complete", {}, "rpc-error");
  odd.request("logging/setLevel", { level: "debug" }, "rpc-error");
  odd.request("tools/call", { name: `${tool}_nosuch`, arguments: {} }, "rpc-error");
  odd.request("tools/call", {}, "rpc-error");
  odd.request("prompts/get", { name: `${tool}_nosuch` }, "rpc-error");
  odd.request("resources/read", { uri: `${tool}://nosuch` }, "rpc-error");
  odd.request("resources/read", { uri: "https://example.com/" }, "rpc-error");
  add({ tool, title: `${tool}: methods and names that aren't there`, steps: [serve(tool, odd)] });

  const early = new Dialogue("a request before initialize", { initialize: false });
  early.request("tools/list");
  early.request("ping");
  add({ tool, title: `${tool}: a request before initialize`, steps: [serve(tool, early)] });

  const root = new Dialogue("--root given before mcp");
  root.request("tools/list");
  root.request("resources/read", { uri: `${tool}://index` });
  add({
    tool,
    title: `${tool}: --root before mcp`,
    steps: [serve(tool, root, { args: ["--root", `docs/${tool}`, "mcp"] })],
  });
  const nowhere = new Dialogue("a directory that isn't a repository", { expectExit: true });
  nowhere.request("tools/list");
  add({
    tool,
    title: `${tool}: no repository`,
    repos: ["no-repository"],
    steps: [serve(tool, nowhere)],
  });
  const wrongRoot = new Dialogue("--root names a directory with no log", { expectExit: true });
  wrongRoot.request("tools/list");
  add({
    tool,
    title: `${tool}: --root names nothing`,
    steps: [serve(tool, wrongRoot, { args: ["--root", "nosuchdir", "mcp"] })],
  });
}

// ---- protocol revisions and the names of clients ----------------------------------------------
for (const tool of TOOLS) {
  for (const [name, version] of [
    ["the newest the SDK supports", LATEST],
    ["the one before it", PROTOCOL_PREVIOUS],
    ["an older one", "2025-03-26"],
    ["one the server doesn't know", "2099-01-01"],
    [
      "the revision without a handshake, which says who the client is in every request",
      PROTOCOL_STATELESS,
    ],
  ]) {
    const d = new Dialogue(`protocol ${version}`, { protocolVersion: version });
    d.request("tools/list");
    d.request("resources/templates/list");
    d.request("skills/list");
    add({ tool, title: `${tool}: protocol ${version}, ${name}`, steps: [serve(tool, d)] });
  }

  // The client's name: given, empty, one that can't be an agent name, one that needs rewriting,
  // one with a version only; with and without ARK_AGENT as the fallback. The write records who
  // wrote it, and says why when the name isn't the client's own.
  const note = (d) =>
    tool === "adr"
      ? d.call("adr_note", { id: "{fx.decision.base}", text: "A note." }, "ok")
      : d.call("issues_comment", { id: "{fx.issue.leaf}", text: "A comment." }, "ok");
  for (const [what, client] of [
    ["a client with a name", { name: "claude-code", version: "2.1" }],
    ["a client with an empty name", { name: "", version: "1" }],
    ["a client with a blank name", { name: "   ", version: "1" }],
    ["a client whose name has no usable character", { name: "!!!///", version: "1" }],
    ["a client whose name needs rewriting", { name: "My Client/Beta (2)", version: "1" }],
    ["a client whose name is too long", { name: `a${"b".repeat(100)}`, version: "1" }],
    ["a client whose name starts with a symbol", { name: "@scope/client", version: "1" }],
    ["a client whose name has a non-Latin letter", { name: "Ünïcode client", version: "1" }],
  ]) {
    for (const [fallback, env] of [
      ["no ARK_AGENT", {}],
      ["ARK_AGENT set", { ARK_AGENT: "fallback-agent" }],
    ]) {
      const d = new Dialogue(`${what}, ${fallback}`, { client });
      note(d);
      add({ tool, title: `${tool}: ${what}, ${fallback}`, steps: [serve(tool, d, { env })] });
    }
  }
  // The revision without a handshake: the client's name is in the `_meta` of the request.
  for (const [what, client] of [
    ["a client with a name", { name: "claude-code", version: "2.1" }],
    ["a client whose name needs rewriting", { name: "My Client/Beta (2)", version: "1" }],
    ["a client with an empty name", { name: "", version: "1" }],
    ["no client", null],
  ]) {
    for (const [fallback, env] of [
      ["no ARK_AGENT", {}],
      ["ARK_AGENT set", { ARK_AGENT: "fallback-agent" }],
    ]) {
      const d = new Dialogue(`${what}, ${fallback}, without a handshake`, {
        protocolVersion: PROTOCOL_STATELESS,
        client,
      });
      note(d);
      add({
        tool,
        title: `${tool}: ${what}, ${fallback}, without a handshake`,
        steps: [serve(tool, d, { env })],
      });
    }
  }
  // A client that sends no name at all, or no client at all, is refused by initialize.
  for (const [what, client] of [
    ["clientInfo without a name", { version: "1" }],
    ["clientInfo without a version", { name: "claude-code" }],
    ["no clientInfo", null],
  ]) {
    const d = new Dialogue(what, { client, initializeExpect: "rpc-error", expectExit: true });
    d.request("tools/list");
    add({ tool, title: `${tool}: ${what}`, steps: [serve(tool, d)] });
  }
}

// ---- prompts ----------------------------------------------------------------------------------
{
  const d = new Dialogue("every prompt, with and without its arguments");
  d.request("prompts/get", { name: "adr_draft_from_discussion" });
  d.request("prompts/get", { name: "adr_draft_from_discussion", arguments: { title: "Use Rust" } });
  d.request("prompts/get", {
    name: "adr_draft_from_discussion",
    arguments: { template: "nygard" },
  });
  d.request("prompts/get", {
    name: "adr_draft_from_discussion",
    arguments: { supersedes: "{fx.decision.base}" },
  });
  d.request("prompts/get", {
    name: "adr_draft_from_discussion",
    arguments: { title: "Use Rust", template: "nygard", supersedes: "{fx.decision.base.n}" },
  });
  d.request("prompts/get", { name: "adr_draft_from_discussion", arguments: {} });
  d.request(
    "prompts/get",
    { name: "adr_draft_from_discussion", arguments: { nosuch: "x" } },
    "rpc-error",
  );
  d.request(
    "prompts/get",
    { name: "adr_draft_from_discussion", arguments: { title: "x".repeat(1001) } },
    "rpc-error",
  );
  d.request(
    "prompts/get",
    { name: "adr_draft_from_discussion", arguments: { title: "a\u0000b" } },
    "rpc-error",
  );
  d.request(
    "prompts/get",
    { name: "adr_draft_from_discussion", arguments: { title: 7 } },
    "rpc-error",
  );
  d.request(
    "prompts/get",
    { name: "adr_draft_from_discussion", arguments: { template: "nosuch" } },
    "rpc-error",
  );
  add({
    tool: "adr",
    title: "adr: prompts",
    steps: [serve("adr", d)],
  });
}
{
  const d = new Dialogue("every prompt, with and without its arguments");
  d.request("prompts/get", { name: "issues_from_discussion" });
  d.request("prompts/get", { name: "issues_from_discussion", arguments: { title: "Ship it" } });
  d.request("prompts/get", { name: "issues_from_discussion", arguments: { template: "bug" } });
  d.request("prompts/get", {
    name: "issues_from_discussion",
    arguments: { parent: "{fx.issue.root}" },
  });
  d.request("prompts/get", {
    name: "issues_from_discussion",
    arguments: { title: "Ship it", template: "feature", parent: "{fx.issue.root.n}" },
  });
  d.request(
    "prompts/get",
    { name: "issues_from_discussion", arguments: { nosuch: "x" } },
    "rpc-error",
  );
  d.request("prompts/get", { name: "issues_breakdown" }, "rpc-error");
  d.request("prompts/get", { name: "issues_breakdown", arguments: { id: "{fx.issue.root}" } });
  d.request("prompts/get", {
    name: "issues_breakdown",
    arguments: { id: "{fx.issue.root.n}", template: "feature" },
  });
  d.request(
    "prompts/get",
    { name: "issues_breakdown", arguments: { id: "zzzzzzzz" } },
    "rpc-error",
  );
  d.request("prompts/get", { name: "issues_breakdown", arguments: { id: "9999" } }, "rpc-error");
  add({
    tool: "issues",
    title: "issues: prompts",
    steps: [serve("issues", d)],
  });
}

// ---- resources and skills ---------------------------------------------------------------------
{
  const d = new Dialogue("every resource and every kind of reading");
  d.request("resources/read", { uri: "adr://index" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.base}" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.base.n}" });
  d.request("resources/read", { uri: "adr://decision/ADR-{fx.decision.base.n}" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.proposed}" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.v1}" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.deprecated}" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.rejected}" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.withdrawn}" });
  d.request("resources/read", { uri: "adr://decision/{fx.decision.malformed}" }, "rpc-error");
  d.request("resources/read", { uri: "adr://decision/zzzzzzzz" }, "rpc-error");
  d.request("resources/read", { uri: "adr://decision/9999" }, "rpc-error");
  d.request("resources/read", { uri: "adr://decision/" }, "rpc-error");
  d.request("resources/read", { uri: "adr://decision/a/b" }, "rpc-error");
  d.request("resources/read", { uri: "adr://nosuch" }, "rpc-error");
  d.request("resources/read", { uri: "skill://adr/SKILL.md" });
  d.request("resources/read", { uri: "skill://nosuch/SKILL.md" }, "rpc-error");
  d.request("skills/get", { uri: "skill://adr/SKILL.md" });
  d.request("skills/get", { uri: "skill://nosuch/SKILL.md" }, "rpc-error");
  add({
    tool: "adr",
    title: "adr: resources and skills",
    repos: ["fixture", "fixture-no-config"],
    steps: [serve("adr", d)],
  });
}
{
  const d = new Dialogue("every resource and every kind of reading");
  d.request("resources/read", { uri: "issues://index" });
  d.request("resources/read", { uri: "issues://ready" });
  d.request("resources/read", { uri: "issues://issue/{fx.issue.leaf}" });
  d.request("resources/read", { uri: "issues://issue/{fx.issue.leaf.n}" });
  d.request("resources/read", { uri: "issues://issue/%3F{fx.issue.leaf.n}" });
  d.request("resources/read", { uri: "issues://issue/{fx.issue.progress}" });
  d.request("resources/read", { uri: "issues://issue/{fx.issue.done}" });
  d.request("resources/read", { uri: "issues://issue/{fx.issue.dup}" });
  d.request("resources/read", { uri: "issues://issue/{fx.issue.blocked}" });
  d.request("resources/read", { uri: "issues://issue/{fx.issue.malformed}" }, "rpc-error");
  d.request("resources/read", { uri: "issues://issue/zzzzzzzz" }, "rpc-error");
  d.request("resources/read", { uri: "issues://issue/9999" }, "rpc-error");
  d.request("resources/read", { uri: "issues://issue/" }, "rpc-error");
  d.request("resources/read", { uri: "issues://nosuch" }, "rpc-error");
  d.request("resources/read", { uri: "skill://issues/SKILL.md" });
  d.request("resources/read", { uri: "skill://nosuch/SKILL.md" }, "rpc-error");
  d.request("skills/get", { uri: "skill://issues/SKILL.md" });
  d.request("skills/get", { uri: "skill://nosuch/SKILL.md" }, "rpc-error");
  add({
    tool: "issues",
    title: "issues: resources and skills",
    repos: ["fixture", "fixture-no-config"],
    steps: [serve("issues", d)],
  });
}

// ---- the read tools, each with every optional argument ------------------------------------------
{
  const d = new Dialogue("every read tool");
  d.call("adr_search", { query: "postgresql" }, "ok");
  d.call("adr_search", { query: "use rest", include_inactive: true }, "ok");
  d.call("adr_search", { query: "use", limit: 2 }, "ok");
  d.call("adr_search", { query: "nosuchwordanywhere" }, "ok");
  d.call("adr_get", { id: "{fx.decision.base}" }, "ok");
  d.call("adr_get", { id: "{fx.decision.base.n}", include_history: true }, "ok");
  d.call("adr_get", { id: "{fx.decision.base}", ref: "{commit.mid}" }, "ok");
  d.call("adr_get", { id: "{fx.decision.v1}", include_history: true }, "ok");
  d.call("adr_get", { id: "{fx.decision.proposed}" }, "ok");
  d.call("adr_get", { id: "zzzzzzzz" }, "error");
  d.call("adr_list", {}, "ok");
  d.call("adr_list", { status: ["accepted", "proposed"] }, "ok");
  d.call("adr_list", { limit: 3 }, "ok");
  d.call("adr_list", { status: ["superseded"], limit: 1 }, "ok");
  d.call("adr_templates", {}, "ok");
  d.call("adr_for_path", { paths: ["{path.governed}"] }, "ok");
  d.call("adr_for_path", { paths: ["{path.governed}", "{path.other}", "nosuch/file.ts"] }, "ok");
  add({
    tool: "adr",
    title: "adr: the read tools",
    steps: [serve("adr", d)],
  });

  const s = new Dialogue("the read tools on a source");
  s.call("adr_search", { query: "platform", source: "{source.name}" }, "ok");
  s.call("adr_list", { source: "{source.name}" }, "ok");
  s.call("adr_list", { source: "nosuch" }, "error");
  add({
    tool: "adr",
    title: "adr: the read tools on a source",
    repos: ["fixture-source-unfetched", "fixture-source-fetched"],
    steps: [serve("adr", s)],
  });
}
{
  const d = new Dialogue("every read tool");
  d.call("issues_search", { query: "login" }, "ok");
  d.call("issues_search", { query: "login", include_closed: true }, "ok");
  d.call("issues_search", { query: "the", limit: 2 }, "ok");
  d.call("issues_get", { id: "{fx.issue.leaf}" }, "ok");
  d.call("issues_get", { id: "{fx.issue.leaf.n}", include_history: true }, "ok");
  d.call("issues_get", { id: "{fx.issue.progress}", include_comments: true }, "ok");
  d.call("issues_get", { id: "{fx.issue.root}", ref: "{commit.mid}" }, "ok");
  d.call(
    "issues_get",
    { id: "{fx.issue.dup}", include_history: true, include_comments: true },
    "ok",
  );
  d.call("issues_get", { id: "zzzzzzzz" }, "error");
  d.call("issues_list", {}, "ok");
  d.call("issues_list", { state: ["closed"] }, "ok");
  d.call("issues_list", { state: ["open", "in-progress"], limit: 4 }, "ok");
  d.call("issues_list", { label: ["priority:high"] }, "ok");
  d.call("issues_list", { assignee: ["alice"] }, "ok");
  d.call("issues_ready", {}, "ok");
  d.call("issues_ready", { label: ["type:bug"], limit: 2 }, "ok");
  d.call("issues_ready", { mine: true }, "ok");
  d.call("issues_for_path", { paths: ["{path.governed}"] }, "ok");
  d.call("issues_for_path", { paths: ["{path.governed}", "{path.other}", "nosuch/file.ts"] }, "ok");
  d.call("issues_templates", {}, "ok");
  add({
    tool: "issues",
    title: "issues: the read tools",
    steps: [serve("issues", d)],
  });

  const s = new Dialogue("the read tools on a source");
  s.call("issues_search", { query: "platform", source: "{source.name}" }, "ok");
  s.call("issues_list", { source: "{source.name}" }, "ok");
  s.call("issues_list", { source: "nosuch" }, "error");
  add({
    tool: "issues",
    title: "issues: the read tools on a source",
    repos: ["fixture-source-unfetched", "fixture-source-fetched"],
    steps: [serve("issues", s)],
  });
}

// ---- the write tools, each with every optional argument -----------------------------------------
// A dialogue gives no record more than three events, and makes at most two new records. Events and
// records made in one second sort by their random ids, the runner matches the orders of a few runs
// of each side (runner.mjs, `eventOrder`), and the number of orders grows with the factorial. So
// the calls are spread over the records of the fixture, and a new record is linked only to records
// whose lists are empty, where its place among the others can't differ.
{
  const adr = (title, build, extra = {}) => {
    const d = new Dialogue(title);
    build(d);
    add({
      tool: "adr",
      title: `adr: ${title}`,
      steps: [...policyEdits("adr", OPEN.adr), serve("adr", d)],
      ...extra,
    });
  };
  adr(
    "a proposal made, updated and noted; one made with a template and what it supersedes",
    (d) => {
      const p = d.call("adr_propose", { title: "Use Rust", sections: SECTIONS.adr }, "ok");
      d.call(
        "adr_propose",
        {
          title: "Use Go",
          template: "nygard",
          sections: SECTIONS.adr,
          supersedes: ["{fx.decision.pairA}"],
        },
        "ok",
      );
      d.call(
        "adr_update_draft",
        { id: d.out(p, "decision.id"), sections: { context: "Changed." } },
        "ok",
      );
      d.call("adr_note", { id: d.out(p, "decision.id"), text: "A note." }, "ok");
    },
  );
  adr("decisions linked with each relation", (d) => {
    d.call("adr_link", { id: "{fx.decision.proposed}", to: "{fx.decision.base}" }, "ok");
    d.call(
      "adr_link",
      { id: "{fx.decision.proposed}", to: "{fx.decision.v3}", rel: "relates-to" },
      "ok",
    );
    d.call(
      "adr_link",
      { id: "{fx.decision.replacer}", to: "{fx.decision.v3}", rel: "refines" },
      "ok",
    );
    d.call(
      "adr_link",
      { id: "{fx.decision.merger}", to: "{fx.decision.v3}", rel: "depends-on" },
      "ok",
    );
    d.call("adr_note", { id: "{fx.decision.base}", text: "A note." }, "ok");
  });
  adr("decisions scoped with set, add and remove", (d) => {
    d.call("adr_scope", { id: "{fx.decision.proposed}", set: ["src/**", "lib/**"] }, "ok");
    d.call("adr_scope", { id: "{fx.decision.merger}", add: ["scripts/*.sh"] }, "ok");
    d.call("adr_scope", { id: "{fx.decision.merger}", remove: ["scripts/*.sh"] }, "ok");
    d.call(
      "adr_scope",
      { id: "{fx.decision.replacer}", add: ["docs/**"], remove: ["src/**"] },
      "ok",
    );
    d.call("adr_scope", { id: "{fx.decision.base}", set: ["src/**", "lib/**"] }, "ok");
  });
  adr("decisions accepted with and without their scope", (d) => {
    d.call("adr_accept", { id: "{fx.decision.replacer}", copy_scope: true }, "ok");
    d.call("adr_accept", { id: "{fx.decision.merger}", copy_scope: false }, "ok");
    d.call("adr_accept", { id: "{fx.decision.proposed}" }, "ok");
  });
  adr("a proposal rejected, one withdrawn with a reason, one without", (d) => {
    const p = d.call("adr_propose", { title: "Use Zig", sections: SECTIONS.adr }, "ok");
    d.call("adr_reject", { id: d.out(p, "decision.id"), reason: "No." }, "ok");
    d.call("adr_withdraw", { id: "{fx.decision.proposed}", reason: "Changed my mind." }, "ok");
    d.call("adr_withdraw", { id: "{fx.decision.merger}" }, "ok");
  });
  adr("decisions deprecated and superseded", (d) => {
    d.call("adr_deprecate", { id: "{fx.decision.v3}", reason: "Old." }, "ok");
    d.call("adr_supersede", { id: "{fx.decision.base}", by: "{fx.decision.pairA}" }, "ok");
    d.call(
      "adr_supersede",
      { id: "{fx.decision.pairB}", by: "{fx.decision.cross}", reason: "Replaced." },
      "ok",
    );
  });

  const w = new Dialogue("the write tools on a log with auto_commit off");
  const p = w.call("adr_propose", { title: "Use Rust", sections: { context: "Because." } }, "ok");
  w.call("adr_update_draft", { id: w.out(p, "decision.id"), sections: SECTIONS.adr }, "ok");
  w.call("adr_note", { id: "{fx.decision.base}", text: "A note." }, "ok");
  add({
    tool: "adr",
    title: "adr: the write tools with auto_commit off",
    steps: [edit("adr", "auto_commit = true", "auto_commit = false"), serve("adr", w)],
  });
  const incomplete = new Dialogue("an incomplete draft with auto_commit on");
  incomplete.call(
    "adr_propose",
    { title: "Use Rust", sections: { context: "Because." } },
    "refused",
  );
  incomplete.call("adr_propose", { title: "Use Rust" }, "refused");
  incomplete.call("adr_propose", { title: "Use Rust", template: "nosuch", sections: {} }, "error");
  add({ tool: "adr", title: "adr: an incomplete draft", steps: [serve("adr", incomplete)] });

  const bad = new Dialogue("invalid arguments");
  bad.call("adr_propose", {}, "error");
  bad.call("adr_propose", { title: "" }, "error");
  bad.call("adr_propose", { title: "x".repeat(201) }, "error");
  bad.call("adr_propose", { title: "Use Rust", nosuch: 1 }, "error");
  bad.call("adr_propose", { title: "Use Rust", template: "Not A Template" }, "error");
  bad.call("adr_propose", { title: "Use Rust", sections: { Bad_Id: "x" } }, "error");
  bad.call("adr_propose", { title: "Use Rust", sections: [] }, "error");
  bad.call("adr_get", { id: 7 }, "error");
  bad.call("adr_get", {}, "error");
  bad.call("adr_search", { query: "x", limit: 0 }, "error");
  bad.call("adr_search", { query: "x", limit: 101 }, "error");
  bad.call("adr_search", { query: "x", source: "Not Valid" }, "error");
  bad.call("adr_list", { status: ["nosuch"] }, "error");
  bad.call("adr_list", { status: [] }, "error");
  bad.call("adr_list", { status: ["accepted", "accepted"] }, "error");
  bad.call("adr_for_path", { paths: [] }, "error");
  bad.call("adr_scope", { id: "{fx.decision.pairA}" }, "error");
  bad.call("adr_scope", { id: "{fx.decision.pairA}", set: "src/**" }, "error");
  bad.call("adr_note", { id: "{fx.decision.base}" }, "error");
  bad.call(
    "adr_link",
    { id: "{fx.decision.base}", to: "{fx.decision.v3}", rel: "blocks" },
    "error",
  );
  bad.call("adr_update_draft", { id: "{fx.decision.proposed}", sections: {} }, "error");
  bad.call("adr_withdraw", { id: "{fx.decision.proposed}", extra: true }, "error");
  bad.call("adr_templates", { nosuch: 1 }, "error");
  add({ tool: "adr", title: "adr: invalid arguments", steps: [serve("adr", bad)] });

  const decisionTools = new Dialogue("invalid arguments");
  decisionTools.call("adr_accept", {}, "error");
  decisionTools.call("adr_accept", { id: "{fx.decision.proposed}", copy_scope: "yes" }, "error");
  decisionTools.call("adr_reject", { id: "{fx.decision.proposed}" }, "error");
  decisionTools.call("adr_reject", { id: "{fx.decision.proposed}", reason: "" }, "error");
  decisionTools.call("adr_deprecate", { id: "{fx.decision.base}" }, "error");
  decisionTools.call("adr_supersede", { id: "{fx.decision.base}" }, "error");
  decisionTools.call("adr_supersede", { id: "{fx.decision.base}", by: 7 }, "error");
  add({
    tool: "adr",
    title: "adr: invalid arguments of the decision tools",
    steps: [...policyEdits("adr", OPEN.adr), serve("adr", decisionTools)],
  });

  adr("a decision that isn't there, and writes that the state refuses", (d) => {
    d.call("adr_note", { id: "zzzzzzzz", text: "A note." }, "error");
    d.call("adr_link", { id: "{fx.decision.base}", to: "zzzzzzzz" }, "error");
    d.call("adr_withdraw", { id: "{fx.decision.base}" }, "refused");
    d.call("adr_update_draft", { id: "{fx.decision.base}", sections: { context: "x" } }, "refused");
    d.call("adr_scope", { id: "{fx.decision.rejected}", set: ["src/**"] }, "refused");
    d.call("adr_scope", { id: "{fx.decision.base}", set: ["nosuch/**"] }, "ok");
  });
}
{
  const issues = (title, build, extra = {}) => {
    const d = new Dialogue(title);
    build(d);
    add({
      tool: "issues",
      title: `issues: ${title}`,
      steps: [...policyEdits("issues", OPEN.issues), serve("issues", d)],
      ...extra,
    });
  };
  issues(
    "an issue opened and updated, one opened with every argument, one closed as a duplicate",
    (d) => {
      const p = d.call("issues_open", { title: "Ship it", sections: SECTIONS.issues }, "ok");
      const q = d.call(
        "issues_open",
        {
          title: "Fix it",
          template: "bug",
          sections: {
            summary: "Broken.",
            reproduce: "Run it.",
            expected: "Works.",
            actual: "Doesn't.",
            done: "Works.",
          },
          labels: ["type:bug", "area:api"],
          parent: "{fx.issue.bug}",
          depends_on: ["{fx.issue.reopened}", "{fx.issue.c2.n}"],
        },
        "ok",
      );
      d.call("issues_update", { id: d.out(p, "issue.id"), title: "Ship it now" }, "ok");
      d.call(
        "issues_close",
        {
          id: d.out(p, "issue.id"),
          resolution: "duplicate",
          of: d.out(q, "issue.id"),
          reason: "Same thing.",
        },
        "ok",
      );
    },
  );
  issues("descriptions updated with a title, with sections and with both", (d) => {
    d.call("issues_update", { id: "{fx.issue.leaf}", title: "Fix the login now" }, "ok");
    d.call("issues_update", { id: "{fx.issue.c1}", sections: { goal: "Do it well." } }, "ok");
    d.call(
      "issues_update",
      {
        id: "{fx.issue.c2}",
        title: "Ship the build for real",
        sections: { notes: "Some notes.", goal: "Do it right." },
      },
      "ok",
    );
  });
  issues("comments, and work started and stopped", (d) => {
    d.call("issues_comment", { id: "{fx.issue.leaf}", text: "A comment." }, "ok");
    d.call("issues_start", { id: "{fx.issue.twoPriorities}" }, "ok");
    d.call("issues_stop", { id: "{fx.issue.twoPriorities}" }, "ok");
    d.call("issues_start", { id: "{fx.issue.many}" }, "ok");
    d.call("issues_stop", { id: "{fx.issue.many}", reason: "Waiting." }, "ok");
    d.call("issues_stop", { id: "{fx.issue.progress}", reason: "Paused." }, "ok");
  });
  issues("issues linked and unlinked with each relation", (d) => {
    for (const [source, rel] of [
      ["related", "depends-on"],
      ["twoPriorities", "part-of"],
      ["many", "relates-to"],
    ]) {
      d.call("issues_link", { id: `{fx.issue.${source}}`, to: "{fx.issue.bug}", rel }, "ok");
      d.call("issues_unlink", { id: `{fx.issue.${source}}`, to: "{fx.issue.bug}", rel }, "ok");
    }
    d.call("issues_link", { id: "{fx.issue.reopened}", to: "{fx.issue.bug}" }, "ok");
    d.call("issues_unlink", { id: "{fx.issue.reopened}", to: "{fx.issue.bug}" }, "ok");
    d.call(
      "issues_link",
      { id: "{fx.issue.versioned}", to: "adr:{fx.decision.base}", rel: "implements" },
      "ok",
    );
  });
  issues("issues labelled, assigned and scoped with set, add and remove", (d) => {
    d.call("issues_label", { id: "{fx.issue.bug}", set: ["area:ui", "type:feature"] }, "ok");
    d.call("issues_label", { id: "{fx.issue.many}", add: ["priority:high"] }, "ok");
    d.call("issues_label", { id: "{fx.issue.twoPriorities}", remove: ["area:ui"] }, "ok");
    d.call(
      "issues_label",
      { id: "{fx.issue.reopened}", add: ["priority:low"], remove: ["type:bug"] },
      "ok",
    );
    d.call("issues_assign", { id: "{fx.issue.bug}", set: ["alice", "me"] }, "ok");
    d.call("issues_assign", { id: "{fx.issue.many}", add: ["carol"] }, "ok");
    d.call("issues_assign", { id: "{fx.issue.twoPriorities}", remove: ["alice"] }, "ok");
    d.call("issues_scope", { id: "{fx.issue.bug}", set: ["src/**", "lib/**"] }, "ok");
    d.call("issues_scope", { id: "{fx.issue.many}", add: ["scripts/*.sh"] }, "ok");
    d.call("issues_scope", { id: "{fx.issue.leaf}", remove: ["lib/**"] }, "ok");
  });
  issues("issues closed as done, obsolete and won't fix", (d) => {
    d.call("issues_close", { id: "{fx.issue.c1}", resolution: "obsolete", reason: "Gone." }, "ok");
    d.call("issues_close", { id: "{fx.issue.c2}", reason: "Every condition met." }, "ok");
    d.call(
      "issues_close",
      { id: "{fx.issue.leaf}", resolution: "wontfix", reason: "Not worth it." },
      "ok",
    );
  });

  const off = new Dialogue("the write tools on a log with auto_commit off");
  const p = off.call("issues_open", { title: "Ship it", sections: { goal: "Do it." } }, "ok");
  off.call("issues_update", { id: off.out(p, "issue.id"), sections: SECTIONS.issues }, "ok");
  off.call("issues_comment", { id: "{fx.issue.leaf}", text: "A comment." }, "ok");
  add({
    tool: "issues",
    title: "issues: the write tools with auto_commit off",
    steps: [edit("issues", "auto_commit = true", "auto_commit = false"), serve("issues", off)],
  });
  const incomplete = new Dialogue("an incomplete description with auto_commit on");
  incomplete.call("issues_open", { title: "Ship it", sections: { goal: "Do it." } }, "refused");
  incomplete.call("issues_open", { title: "Ship it" }, "refused");
  incomplete.call("issues_open", { title: "Ship it", template: "nosuch", sections: {} }, "error");
  incomplete.call("issues_update", { id: "{fx.issue.leaf}", sections: { goal: "" } }, "refused");
  add({
    tool: "issues",
    title: "issues: an incomplete description",
    steps: [serve("issues", incomplete)],
  });

  const bad = new Dialogue("invalid arguments");
  bad.call("issues_open", {}, "error");
  bad.call("issues_open", { title: "" }, "error");
  bad.call("issues_open", { title: "x".repeat(201) }, "error");
  bad.call("issues_open", { title: "Ship it", nosuch: 1 }, "error");
  bad.call("issues_open", { title: "Ship it", labels: "type:bug" }, "error");
  bad.call("issues_open", { title: "Ship it", depends_on: [1] }, "error");
  bad.call("issues_get", {}, "error");
  bad.call("issues_get", { id: ["x"] }, "error");
  bad.call("issues_search", { query: "" }, "error");
  bad.call("issues_search", { query: "x", limit: 101 }, "error");
  bad.call("issues_list", { state: ["nosuch"] }, "error");
  bad.call("issues_list", { limit: 1001 }, "error");
  bad.call("issues_ready", { limit: 0 }, "error");
  bad.call("issues_ready", { mine: "yes" }, "error");
  bad.call("issues_for_path", {}, "error");
  bad.call("issues_update", { id: "{fx.issue.leaf}" }, "error");
  bad.call("issues_update", { id: "{fx.issue.leaf}", sections: {} }, "error");
  bad.call("issues_comment", { id: "{fx.issue.leaf}" }, "error");
  bad.call("issues_start", {}, "error");
  bad.call("issues_start", { id: "{fx.issue.leaf}", reason: "x" }, "error");
  bad.call("issues_unlink", { id: "{fx.issue.leaf}" }, "error");
  bad.call("issues_stop", { id: "{fx.issue.leaf}", reason: 1 }, "error");
  bad.call("issues_link", { id: "{fx.issue.leaf}", to: "{fx.issue.c1}", rel: "blocks" }, "error");
  bad.call("issues_label", { id: "{fx.issue.leaf}" }, "error");
  bad.call("issues_assign", { id: "{fx.issue.leaf}", set: "alice" }, "error");
  bad.call("issues_scope", { id: "{fx.issue.leaf}" }, "error");
  bad.call("issues_close", { id: "{fx.issue.leaf}", resolution: "nosuch" }, "error");
  bad.call(
    "issues_close",
    { id: "{fx.issue.leaf}", resolution: "done", of: "{fx.issue.c1}" },
    "error",
  );
  bad.call("issues_close", { id: "{fx.issue.leaf}", resolution: "duplicate" }, "error");
  bad.call("issues_templates", { nosuch: 1 }, "error");
  add({ tool: "issues", title: "issues: invalid arguments", steps: [serve("issues", bad)] });

  issues("an issue that isn't there, and writes that the state of the issue refuses", (d) => {
    d.call("issues_comment", { id: "zzzzzzzz", text: "A comment." }, "error");
    d.call("issues_start", { id: "{fx.issue.done}" }, "refused");
    d.call("issues_stop", { id: "{fx.issue.leaf}" }, "refused");
    d.call("issues_close", { id: "{fx.issue.done}", reason: "Again." }, "refused");
    d.call("issues_start", { id: "{fx.issue.blocked}" }, "ok");
    d.call("issues_link", { id: "{fx.issue.leaf}", to: "{fx.issue.leaf}" }, "error");
    d.call("issues_close", { id: "{fx.issue.leaf}", resolution: "wontfix" }, "refused");
    d.call("issues_close", { id: "{fx.issue.leaf}" }, "refused");
  });
}

// ---- the real logs of ark itself: reads only, by what any repository has ---------------------------------
{
  const d = new Dialogue("the read tools, prompts and resources on ark's own log");
  d.call("adr_search", { query: "ledger" }, "ok");
  d.call("adr_get", { id: "{decision.accepted}", include_history: true }, "ok");
  d.call("adr_get", { id: "{decision.accepted.n}", ref: "{commit.head}" }, "ok");
  d.call("adr_list", { status: ["accepted"], limit: 5 }, "ok");
  d.call("adr_for_path", { paths: ["{path.governed}", "{path.other}"] }, "ok");
  d.call("adr_templates", {}, "ok");
  d.request("resources/read", { uri: "adr://index" });
  d.request("resources/read", { uri: "adr://decision/{decision.accepted}" });
  d.request("resources/read", { uri: "adr://decision/{decision.superseded.n}" });
  d.request("prompts/get", { name: "adr_draft_from_discussion", arguments: { title: "Use Rust" } });
  d.request("resources/read", { uri: "skill://adr/SKILL.md" });
  add({ tool: "adr", title: "adr: ark's own log", repos: ["ark"], steps: [serve("adr", d)] });

  const i = new Dialogue("the read tools, prompts and resources on ark's own log");
  i.call("issues_search", { query: "parity" }, "ok");
  i.call("issues_get", { id: "{issue.open}", include_history: true, include_comments: true }, "ok");
  i.call("issues_get", { id: "{issue.closed.n}", ref: "{commit.head}" }, "ok");
  i.call("issues_list", { state: ["open"], limit: 5 }, "ok");
  i.call("issues_ready", { limit: 5 }, "ok");
  i.call("issues_for_path", { paths: ["{path.governed}", "{path.other}"] }, "ok");
  i.call("issues_templates", {}, "ok");
  i.request("resources/read", { uri: "issues://index" });
  i.request("resources/read", { uri: "issues://ready" });
  i.request("resources/read", { uri: "issues://issue/{issue.open}" });
  i.request("resources/read", { uri: "issues://issue/%3F{issue.progress.n}" });
  i.request("prompts/get", { name: "issues_breakdown", arguments: { id: "{issue.parent}" } });
  i.request("resources/read", { uri: "skill://issues/SKILL.md" });
  add({
    tool: "issues",
    title: "issues: ark's own log",
    repos: ["ark"],
    steps: [serve("issues", i)],
  });
}
