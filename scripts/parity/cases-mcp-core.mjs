// What the cases of the two MCP servers are built from: a builder for a dialogue, the steps around
// it, the people an agent can act for, and the one function that adds a case to the list. The
// cases themselves are in cases-mcp.mjs (what a client sees) and cases-refusals.mjs (what an agent
// is refused).
import { PROTOCOL_LATEST } from "./mcp-client.mjs";
import { ref } from "./refs.mjs";

export { PROTOCOL_LATEST, PROTOCOL_PREVIOUS, PROTOCOL_STATELESS } from "./mcp-client.mjs";
export { ref } from "./refs.mjs";

/** The cases of both files; cases.mjs adds them to its list. */
export const MCP_CASES = [];

/** The config files of the two logs. */
export const CONFIG = { issues: "docs/issues/issues.toml", adr: "docs/adr/adr.toml" };

/** Sections that every template of the two tools accepts, complete. */
export const SECTIONS = {
  adr: {
    context: "Because.",
    decision: "We do it.",
    scope: "Everything.",
    consequences: "Some.",
  },
  issues: { goal: "Do it.", done: "It is done." },
};

/** The people an agent acts for, and the agents that act for them. */
export const ALICE = { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: "alice@example.com" };
export const ALICE_OTHER_AGENT = { ARK_AGENT: "agent-b", ARK_ON_BEHALF_OF: "alice@example.com" };
export const BOB = { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: "bob@example.com" };
export const AGENT_ONLY = { ARK_AGENT: "agent-a" };
export const NOBODY = { ARK_AGENT: undefined, ARK_ON_BEHALF_OF: undefined };

/**
 * One dialogue. `call` and `request` return the id of the request, which `out` turns into a
 * reference to a field of that answer's document, for a later request of the same dialogue (or of
 * a later step, with `keep`).
 */
export class Dialogue {
  constructor(title, options = {}) {
    this.title = title;
    this.options = options;
    this.requests = [];
    this.last = 1;
  }

  /** A request; returns its id (the dialogue's `initialize` is 1). */
  request(method, params, expect = "result", says) {
    this.requests.push({
      method,
      ...(params === undefined ? {} : { params }),
      expect,
      ...(says === undefined ? {} : { says }),
    });
    return ++this.last;
  }

  /**
   * A call of a tool. `expect`: "ok", "refused", "error" (isError) or "rpc-error"; `says` is a text
   * the answer must hold: the rule of a refusal, or the reason that a tool isn't listed.
   */
  call(name, args, expect, says) {
    if (expect === undefined)
      throw new Error(`${this.title}: the call of ${name} needs an expectation`);
    return this.request("tools/call", { name, arguments: args ?? {} }, expect, says);
  }

  notify(method, params) {
    this.requests.push({ notify: method, ...(params === undefined ? {} : { params }) });
  }

  /** Changes a file of the repository before the next message. */
  edit(path, from, to) {
    this.requests.push({ replace: path, from, to });
  }

  /** The field `path` of the document of the answer to request `id` (`decision.id`). */
  out(id, path) {
    return ref("this", `${id}.result.structuredContent.${path}`);
  }

  build() {
    return { title: this.title, ...this.options, requests: this.requests };
  }
}

/** A step that runs `<tool> mcp` with this dialogue; `keep` names its answers for later steps. */
export function serve(tool, dialogue, { env, keep, args } = {}) {
  return {
    tool,
    args: args ?? ["mcp"],
    mcp: dialogue.build(),
    ...(env === undefined ? {} : { env }),
    ...(keep === undefined ? {} : { keep }),
  };
}

/** A command of a tool, run by the side under test. */
export const run = (tool, args, { env, keep } = {}) => ({
  tool,
  args,
  ...(env === undefined ? {} : { env }),
  ...(keep === undefined ? {} : { keep }),
});

/** A field of the JSON document that a kept command printed. */
export const printed = (keep, path) => ref(keep, path);

/** A change of a log's config file: `from` must occur in it. */
export const edit = (tool, from, to) => ({ replace: CONFIG[tool], from, to });

/**
 * The text of a config under a policy: adr's keys sit under `[policy]` after `auto_commit`, and
 * issues' replace the values the fixture's config has.
 */
export function policyEdits(tool, policy) {
  if (tool === "adr") {
    const lines = Object.entries(policy).map(([k, v]) => `${k} = ${v}`);
    return lines.length === 0
      ? []
      : [edit("adr", "auto_commit = true", `auto_commit = true\n${lines.join("\n")}`)];
  }
  const out = [];
  if (policy.close_requires_human !== undefined) {
    out.push(
      edit(
        "issues",
        "close_requires_human = false",
        `close_requires_human = ${policy.close_requires_human}`,
      ),
    );
  }
  if (policy.mcp_can_close !== undefined) {
    out.push(edit("issues", "mcp_can_close = true", `mcp_can_close = ${policy.mcp_can_close}`));
  }
  return out;
}

/**
 * Adds a case. `steps` run in order on a copy of each of `repos`; every step's output and what is
 * left in the repository are compared. A case with a dialogue is run once, in text: there is no
 * document to print.
 * @param {{ tool: "adr" | "issues", title: string, steps: object[], repos?: string[], env?: object, about?: string[] }} c
 */
export function add({ tool, title, steps, repos = ["fixture"], env, about = [] }) {
  MCP_CASES.push({
    tool,
    command: "mcp",
    args: ["mcp", `# ${title}`],
    repos,
    json: false,
    steps,
    ...(env === undefined ? {} : { env }),
    mcp: { title, about },
  });
}

/** The default protocol revision of a dialogue. */
export const LATEST = PROTOCOL_LATEST;
