/**
 * MCP server scaffolding for ledger tools (`@nikovirtala/ledger/mcp`): a tool's library functions
 * served over stdio, with input validation, the tool's JSON documents as results, `ark-error/v1`
 * errors and state headers first. Kept out of the other entries, so only `<tool> mcp` loads the
 * MCP SDK.
 *
 * `createMcpHandler` is the MCP server SDK's Streamable HTTP handler, re-exported so a host that mounts
 * a server built by `createMcpServer` uses the SDK version this package pins.
 *
 * The error classes are re-exported so users of this entry share the root entry's classes.
 */
export { createMcpHandler } from "@modelcontextprotocol/server";
export { LedgerError, UsageError } from "../errors.js";
export { mcpAgentName, mcpAttribution } from "./attribution.js";
export {
  createMcpServer,
  type McpServerHandle,
  type McpServerOptions,
} from "./create.js";
export {
  checkResourceId,
  doc,
  GLOBS,
  ID,
  MAX_ID,
  type McpSchema,
  object,
  READ,
  SECTIONS,
  SOURCE,
  sectionsOf,
  str,
  strings,
  TEXT,
  WRITE,
} from "./inputs.js";
export { fallbackAgentFromEnv, personFromEnv, serveMcp, serveMcpHandle } from "./serve.js";
export { SKILLS_CACHE_HINT, skillInstructions, skillUri } from "./skills.js";
export type {
  McpAnnotations,
  McpContext,
  McpKindSpec,
  McpPerson,
  McpPrompt,
  McpPromptArgument,
  McpResource,
  McpResourceContent,
  McpResourceTemplate,
  McpServeOptions,
  McpServerSpec,
  McpSkill,
  McpTool,
  McpToolResult,
} from "./types.js";
