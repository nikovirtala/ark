import type { McpToolResult } from "@nikovirtala/ledger/mcp";
import { mcpAttribution } from "@nikovirtala/ledger/mcp";
import { linkIssue, unlinkIssue } from "../write.js";
import { openLog } from "./tools.js";
import { writeResult } from "./write-tools.js";

/**
 * What `ark_link` and `ark_unlink` ask of issues: `issues_link`'s and `issues_unlink`'s writes for
 * a starting issue, for the shared tools. The shared verb has checked the relation and resolved the
 * target. The write is recorded as the MCP client's agent, and `[policy] auto_commit` decides
 * whether it commits. An unlink without `rel` removes the only relation to the target.
 */
export async function linkThroughIssues(
  verb: "link" | "unlink",
  o: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly id: string;
    readonly to: string;
    readonly given: string;
    readonly rel: string | null;
    readonly ctx: Parameters<typeof mcpAttribution>[1];
    readonly tool: string;
  },
): Promise<McpToolResult> {
  const log = await openLog({ cwd: o.cwd, root: null, env: o.env });
  const { actor, notes } = await mcpAttribution(log.git, o.ctx);
  const write = verb === "link" ? linkIssue : unlinkIssue;
  const d = await write(log, { id: o.id, to: o.to, rel: o.rel, actor }, { notes });
  return writeResult(log, d, {
    tool: o.tool,
    to: o.given,
    ...(o.rel === null ? {} : { rel: o.rel }),
  });
}
