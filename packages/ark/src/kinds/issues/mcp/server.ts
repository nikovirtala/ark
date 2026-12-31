import { parseOnBehalfOf } from "@nikovirtala/ledger";
import { type McpKindSpec, type McpServeOptions, serveMcp } from "@nikovirtala/ledger/mcp";
import type { IssuesConfig } from "../config.js";
import { openIssueLog } from "../log.js";
import { SKILL_MD } from "../skill.js";
import { CLOSE_TOOL, closeAvailability, REOPEN_REASON } from "./policy.js";
import { issuesPrompts } from "./prompts.js";
import { readTools } from "./read-tools.js";
import { indexResource, issueResource, readyResource } from "./resources.js";
import type { IssuesMcpEnv } from "./tools.js";
import { writeTools } from "./write-tools.js";

export const INSTRUCTIONS =
  "Issues in this repository are tracked with issues. Issue files don't show their state: read issues with issues_get or issues://issue/{id}, find work with issues_ready, issues_search and issues_for_path, start it with issues_start, and record progress with issues_comment. Close an issue only when every Done when condition is met, with a reason saying how.";

const READ_TOOLS = [
  "issues_search",
  "issues_get",
  "issues_list",
  "issues_ready",
  "issues_for_path",
  "issues_templates",
];
const WRITE_TOOLS = [
  "issues_open",
  "issues_update",
  "issues_comment",
  "issues_start",
  "issues_stop",
  CLOSE_TOOL,
  "issues_link",
  "issues_unlink",
  "issues_label",
  "issues_assign",
  "issues_scope",
];

/** The tools `issues mcp` lists, in order: `issues_close` only when `[policy] mcp_can_close`. */
export function toolNames(issues: IssuesConfig): string[] {
  const listed = closeAvailability(issues, null).listed;
  return [...READ_TOOLS, ...WRITE_TOOLS.filter((t) => t !== CLOSE_TOOL || listed)];
}

/** What `ark mcp` and `issues mcp` build a server from: issues' part, its instructions and warnings. */
export interface IssuesMcpSpec {
  readonly spec: McpKindSpec;
  readonly instructions: string;
  /** The startup warnings, each written as it is (with its newline) to the server's stderr. */
  readonly warnings: readonly string[];
}

/**
 * issues' part of an MCP server (design §4.2), from the log at `o.cwd` as it is now: the tool
 * list is fixed here, from the close policy at startup (design §7.3). `o.env` goes to git only:
 * attribution comes from the connection (`mcpAttribution`), never from the environment. Opens the
 * log, so an invalid config is an error before anything is served.
 */
export async function issuesMcpSpec(o: {
  readonly cwd: string;
  readonly root: string | null;
  readonly env: NodeJS.ProcessEnv;
  /** What a message tells the user to restart. Default `issues mcp`. */
  readonly serverCommand?: string;
}): Promise<IssuesMcpSpec> {
  const log = await openIssueLog({ cwd: o.cwd, root: o.root, gitOptions: { env: o.env } });
  const e: IssuesMcpEnv = { cwd: o.cwd, root: o.root, env: o.env };
  const close = closeAvailability(log.issues, log.configPath, o.serverCommand);
  const names = toolNames(log.issues);
  const tools = [...readTools(e), ...writeTools(e)].filter((t) => names.includes(t.name));
  const unavailable: Record<string, string> = {
    issues_reopen: REOPEN_REASON,
    ...(close.reason === null ? {} : { [CLOSE_TOOL]: close.reason }),
  };
  return {
    spec: {
      name: "issues",
      tools,
      unavailable,
      resources: [indexResource(e), readyResource(e)],
      resourceTemplates: [issueResource(e)],
      prompts: issuesPrompts(e),
      skills: [{ name: "issues", text: SKILL_MD }],
    },
    instructions: INSTRUCTIONS,
    warnings: close.warning === null ? [] : [close.warning],
  };
}

/**
 * `issues mcp` (design §4.2): checks `ARK_ON_BEHALF_OF` and opens the log first, so a bad
 * environment exits 2 before serving, then serves issues' tools over stdio until the client goes.
 */
export async function serveIssuesMcp(o: {
  readonly cwd: string;
  readonly root: string | null;
  readonly env: NodeJS.ProcessEnv;
  readonly version: string;
  readonly stderr: { write(s: string): void };
  readonly transport?: McpServeOptions["transport"];
}): Promise<void> {
  parseOnBehalfOf(o.env.ARK_ON_BEHALF_OF);
  const { spec, instructions, warnings } = await issuesMcpSpec(o);
  for (const w of warnings) o.stderr.write(w);
  await serveMcp(
    { ...spec, version: o.version, instructions },
    {
      env: o.env,
      stderr: o.stderr,
      ...(o.transport === undefined ? {} : { transport: o.transport }),
    },
  );
}
