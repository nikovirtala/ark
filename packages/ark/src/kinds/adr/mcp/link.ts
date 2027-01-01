import type { McpToolResult } from "@nikovirtala/ledger/mcp";
import { mcpAttribution } from "@nikovirtala/ledger/mcp";
import { linkDecision } from "../write.js";
import { openLog, writeResult } from "./tools.js";

/**
 * What `ark_link` asks of adr: `adr_link`'s write for a starting decision, for the shared tool.
 * The shared verb has checked the relation and resolved the target. The write is recorded as the
 * MCP client's agent, and `[policy] auto_commit` decides whether it commits.
 */
export async function linkThroughAdr(o: {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly id: string;
  readonly to: string;
  readonly rel: string | null;
  readonly ctx: Parameters<typeof mcpAttribution>[1];
  readonly tool: string;
}): Promise<McpToolResult> {
  const log = await openLog({ cwd: o.cwd, root: null, env: o.env });
  const { actor, notes } = await mcpAttribution(log.git, o.ctx);
  const d = await linkDecision(
    log,
    { id: o.id, to: o.to, actor, ...(o.rel === null ? {} : { rel: o.rel }) },
    { notes },
  );
  return writeResult(log, d, { tool: o.tool });
}
