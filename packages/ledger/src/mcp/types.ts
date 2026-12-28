import type { Transport } from "@modelcontextprotocol/server";
import type { JsonValue } from "../errors.js";
import type { StateHeader } from "../surfaces/header.js";

/**
 * The person a server's writes act for: an email address, or nothing, in which case the git
 * identity of the repository counts (ADR-0007) and the caller says why there is none, so the note
 * users see names the right cause.
 */
export type McpPerson =
  | { readonly email: string }
  | { readonly email: null; readonly why: "unset" | "unexpanded-placeholder" };

export interface McpContext {
  /** `clientInfo` from `initialize`; `null` before it (never, in practice). */
  readonly client: { readonly name: string; readonly version: string } | null;
  /** Who this connection's writes act for, as its caller gave it. */
  readonly person: McpPerson;
  /** The agent name recorded when the client sends no usable one; `null` means `mcp-client`. */
  readonly fallbackAgent: string | null;
}

export interface McpAnnotations {
  readonly readOnlyHint?: boolean;
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly openWorldHint?: boolean;
}

export interface McpTool {
  /** `<spec.name>_<verb>`, checked at startup. */
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  /** JSON Schema (2020-12 keywords) with `type: "object"` at the top; compiled at startup. */
  readonly inputSchema: Readonly<Record<string, JsonValue>>;
  /**
   * One sentence appended to every schema-failure message, for rules ajv words poorly (for
   * example `adr_scope needs id and at least one of set, add or remove`).
   */
  readonly inputHint?: string;
  readonly annotations?: McpAnnotations;
  run(input: Readonly<Record<string, JsonValue>>, ctx: McpContext): Promise<McpToolResult>;
}

export interface McpToolResult {
  /** The tool's document: the CLI's `--json` document, unchanged. Must be a JSON object. */
  readonly document: JsonValue;
  /** State headers to lead the text, in order; `[]` when the result shows no subject. */
  readonly headers: readonly StateHeader[];
  /** The rest of the readable text (summary, body). */
  readonly text: string;
}

export interface McpResourceContent {
  readonly header: StateHeader | null;
  readonly text: string;
}

export interface McpResource {
  readonly uri: string;
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly mimeType: string;
  read(ctx: McpContext): Promise<McpResourceContent>;
}

export interface McpResourceTemplate {
  /** For example `adr://decision/{id}`: each variable fills a whole path segment. */
  readonly uriTemplate: string;
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly mimeType: string;
  /** `null` means the resource doesn't exist (−32602, as the SDK answers it). */
  read(
    params: Readonly<Record<string, string>>,
    ctx: McpContext,
  ): Promise<McpResourceContent | null>;
}

export interface McpPromptArgument {
  readonly name: string;
  readonly description: string;
  readonly required: boolean;
}

export interface McpPrompt {
  /** `<spec.name>_<verb>`, like a tool. */
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly arguments: readonly McpPromptArgument[];
  /** The text of the single user message. */
  get(args: Readonly<Record<string, string>>, ctx: McpContext): Promise<string>;
}

/** An agent skill the server serves through the Skills extension (SEP-2640). */
export interface McpSkill {
  /** The skill's name: the folder in its URI (`skill://<name>/SKILL.md`) and its frontmatter `name`. */
  readonly name: string;
  /** The SKILL.md text: the string the tool's `init` writes, so the two can't differ. */
  readonly text: string;
}

/**
 * One kind's part of a server (`adr`, `issues`): what it serves and the prefix its names start
 * with. A server serves the parts of several.
 */
export interface McpKindSpec {
  /** The kind's name, such as `adr`: the prefix of every tool and prompt it claims. */
  readonly name: string;
  readonly tools: readonly McpTool[];
  /** Tools the server knows but doesn't list, each with the reason a call gets. */
  readonly unavailable?: Readonly<Record<string, string>>;
  readonly resources?: readonly McpResource[];
  readonly resourceTemplates?: readonly McpResourceTemplate[];
  readonly prompts?: readonly McpPrompt[];
  /**
   * Skills to serve through the Skills extension. The server's instructions end with a pointer
   * to each, by name and URI. The skill's version is the server's `version`.
   */
  readonly skills?: readonly McpSkill[];
}

/** A server of one kind: the spec plus the server's own name and version, as `serveMcp` takes. */
export interface McpServerSpec extends McpKindSpec {
  /** The server name is the spec's `name`. */
  readonly version: string;
  readonly instructions?: string;
}

export interface McpServeOptions {
  /** Where `ARK_AGENT` and `ARK_ON_BEHALF_OF` are read from. Default `process.env`. */
  readonly env?: NodeJS.ProcessEnv;
  /** Default `process.stderr`. */
  readonly stderr?: { write(s: string): void };
  /** Default: a `StdioServerTransport` on `process.stdin` and `process.stdout`. */
  readonly transport?: Transport;
}
