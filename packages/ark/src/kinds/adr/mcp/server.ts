import { parseOnBehalfOf } from "@nikovirtala/ledger";
import { type McpKindSpec, type McpServeOptions, serveMcp } from "@nikovirtala/ledger/mcp";
import { openDecisionLog } from "../log.js";
import { SKILL_MD } from "../skill.js";
import { DECISION_TOOLS, decisionToolsAvailable } from "./policy.js";
import { draftPrompt } from "./prompt.js";
import { decisionResource, indexResource } from "./resources.js";
import { type AdrMcpEnv, alwaysOnTools, decisionTools } from "./tools.js";

export const INSTRUCTIONS =
  "Architecture decisions in this repository are managed by adr. Decision files don't show their status: read decisions with adr_get or adr://decision/{id}, check adr_for_path and adr_search before changing architecture, and propose changes with adr_propose; a human accepts them.";

/** What `ark mcp` and `adr mcp` build a server from: adr's part, its instructions and warnings. */
export interface AdrMcpSpec {
  readonly spec: McpKindSpec;
  readonly instructions: string;
  /** The startup warnings, each written as it is (with its newline) to the server's stderr. */
  readonly warnings: readonly string[];
}

/**
 * adr's part of an MCP server (design §7.2), from the log at `o.cwd` as it is now: the tool list
 * is fixed here, from `[policy] mcp_can_decide` at startup. `o.env` goes to git only: attribution
 * comes from the connection (`mcpAttribution`), never from the environment. Opens the log, so
 * an invalid config is an error before anything is served.
 */
export async function adrMcpSpec(o: {
  readonly cwd: string;
  readonly root: string | null;
  readonly env: NodeJS.ProcessEnv;
  /** What a message tells the user to restart. Default `adr mcp`. */
  readonly serverCommand?: string;
}): Promise<AdrMcpSpec> {
  const log = await openDecisionLog({ cwd: o.cwd, root: o.root, gitOptions: { env: o.env } });
  const serverCommand = o.serverCommand ?? "adr mcp";
  const e: AdrMcpEnv = { cwd: o.cwd, root: o.root, env: o.env, serverCommand };
  const decide = decisionToolsAvailable(log.adr);
  const tools = [...alwaysOnTools(e), ...(decide ? decisionTools(e) : [])];
  const unavailable: Record<string, string> = {};
  const warnings: string[] = [];
  if (decide && log.adr.acceptRequiresHuman) {
    warnings.push(
      "adr: warning: adr_accept refuses agents while [policy] accept_requires_human is true\n",
    );
  }
  if (!decide) {
    const where = log.configPath ?? "adr.toml (not present)";
    for (const name of DECISION_TOOLS) {
      unavailable[name] =
        `[policy] mcp_can_decide is false in ${where}; a human decides with the adr CLI, or set it to true and restart ${serverCommand}`;
    }
  }
  return {
    spec: {
      name: "adr",
      tools,
      unavailable,
      resources: [indexResource(e)],
      resourceTemplates: [decisionResource(e)],
      prompts: [draftPrompt(e)],
      skills: [{ name: "adr", text: SKILL_MD }],
    },
    instructions: INSTRUCTIONS,
    warnings,
  };
}

/**
 * `adr mcp` (design §7.2): checks `ARK_ON_BEHALF_OF` and opens the log first, so a bad
 * environment exits 2 before serving, then serves adr's tools over stdio until the client goes.
 */
export async function serveAdrMcp(o: {
  readonly cwd: string;
  readonly root: string | null;
  readonly env: NodeJS.ProcessEnv;
  readonly version: string;
  readonly stderr: { write(s: string): void };
  readonly transport?: McpServeOptions["transport"];
}): Promise<void> {
  parseOnBehalfOf(o.env.ARK_ON_BEHALF_OF);
  const { spec, instructions, warnings } = await adrMcpSpec(o);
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
