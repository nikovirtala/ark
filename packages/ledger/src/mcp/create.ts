import { McpServer, ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server";
import type { ValidateFunction } from "ajv/dist/2020.js";
import {
  ConfigError,
  InvalidArgumentError,
  type JsonValue,
  LedgerError,
  UsageError,
} from "../errors.js";
import { withNewGitOperation } from "../git/operation.js";
import { parseOnBehalfOf } from "../surfaces/actor.js";
import { renderStateHeader } from "../surfaces/header.js";
import { errorResult, toolResult } from "./results.js";
import {
  checkSkills,
  skillCatalog,
  skillInstructions,
  skillResources,
  skillUri,
} from "./skills.js";
import type {
  McpContext,
  McpKindSpec,
  McpPerson,
  McpPrompt,
  McpResource,
  McpResourceContent,
  McpResourceTemplate,
  McpSkill,
  McpTool,
} from "./types.js";
import { compileUriTemplate, type UriTemplate } from "./uri.js";
import { compileInputSchema, formatInputErrors } from "./validate.js";

const MAX_PROMPT_ARGUMENT = 1000;

const SERVER_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** The prefix rule of tool and prompt names (`<tool>_<verb>`); hyphens in the tool become `_`. */
function namePattern(server: string): RegExp {
  return new RegExp(`^${server.replace(/-/g, "_")}_[a-z][a-z0-9_]{0,47}$`);
}

/** What the specs of one server have claimed so far: tool and prompt names, and resource URIs. */
interface Claims {
  readonly names: Map<string, McpKindSpec>;
  readonly uris: Map<string, McpKindSpec>;
}

/**
 * The checks of one spec: a bad spec is a bug in the tool, reported before anything is served.
 * `claims` is shared by the specs of one server, so a name or URI two specs claim is refused as
 * one a spec claims twice is.
 */
function checkSpec(
  spec: McpKindSpec,
  claims: Claims,
): {
  validators: Map<string, ValidateFunction>;
  templates: UriTemplate[];
} {
  if (!SERVER_NAME.test(spec.name)) {
    throw new InvalidArgumentError(`MCP server name ${JSON.stringify(spec.name)} is invalid`);
  }
  checkSkills(spec.name, spec.skills ?? []);
  const pattern = namePattern(spec.name);
  const claim = (what: string, name: string) => {
    if (!pattern.test(name)) {
      throw new InvalidArgumentError(
        `${spec.name}: ${what} name ${JSON.stringify(name)} must match ${pattern.source}`,
      );
    }
    const owner = claims.names.get(name);
    if (owner === spec) throw new InvalidArgumentError(`${spec.name}: ${name} is defined twice`);
    if (owner !== undefined) {
      throw new InvalidArgumentError(
        `${name} is claimed by two specs: ${owner.name} and ${spec.name}`,
      );
    }
    claims.names.set(name, spec);
  };
  const validators = new Map<string, ValidateFunction>();
  for (const tool of spec.tools) {
    claim("tool", tool.name);
    if (
      tool.inputHint !== undefined &&
      (tool.inputHint.length < 1 || tool.inputHint.length > 200 || /[\r\n]/.test(tool.inputHint))
    ) {
      throw new InvalidArgumentError(
        `tool ${tool.name}: inputHint must be one line of 1-200 characters`,
      );
    }
    validators.set(tool.name, compileInputSchema(tool.name, tool.inputSchema));
  }
  for (const name of Object.keys(spec.unavailable ?? {})) claim("tool", name);
  for (const prompt of spec.prompts ?? []) claim("prompt", prompt.name);
  for (const uri of [
    ...(spec.resources ?? []).map((r) => r.uri),
    ...(spec.skills ?? []).map((s) => skillUri(s.name)),
    ...(spec.resourceTemplates ?? []).map((r) => r.uriTemplate),
  ]) {
    const owner = claims.uris.get(uri);
    if (owner === spec) {
      throw new InvalidArgumentError(`${spec.name}: resource ${uri} is defined twice`);
    }
    if (owner !== undefined) {
      throw new InvalidArgumentError(
        `resource ${uri} is claimed by two specs: ${owner.name} and ${spec.name}`,
      );
    }
    claims.uris.set(uri, spec);
  }
  const templates = (spec.resourceTemplates ?? []).map((r) => compileUriTemplate(r.uriTemplate));
  return { validators, templates };
}

/**
 * How a resource read's or prompt get's exception reaches the client: a usage error is the
 * caller's (−32602), another ledger error or a bug is the server's (−32603), a bug also on stderr.
 */
function requestError(
  err: unknown,
  o: { readonly server: string; readonly stderr: { write(s: string): void } },
): ProtocolError {
  if (err instanceof ProtocolError) return err;
  if (err instanceof UsageError)
    return new ProtocolError(ProtocolErrorCode.InvalidParams, err.message);
  if (err instanceof LedgerError) {
    return new ProtocolError(ProtocolErrorCode.InternalError, `${err.code}: ${err.message}`);
  }
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error && err.stack !== undefined ? `${err.stack}\n` : "";
  o.stderr.write(`${o.server}: internal error: ${message}\n${stack}`);
  return new ProtocolError(ProtocolErrorCode.InternalError, `internal error: ${message}`);
}

const resourceText = (c: McpResourceContent) =>
  c.header === null ? c.text : `${renderStateHeader(c.header)}\n${c.text}`;

/** The prompt's arguments, checked: declared names only, required ones present, short, no NUL. */
function promptArguments(
  prompt: McpPrompt,
  given: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const args = { ...(given ?? {}) };
  const declared = new Set(prompt.arguments.map((a) => a.name));
  const invalid = (why: string) =>
    new ProtocolError(ProtocolErrorCode.InvalidParams, `${prompt.name}: ${why}`);
  for (const [name, value] of Object.entries(args)) {
    if (!declared.has(name)) throw invalid(`unknown argument ${name}`);
    if (typeof value !== "string") throw invalid(`argument ${name} must be a string`);
    if (value.length > MAX_PROMPT_ARGUMENT) {
      throw invalid(`argument ${name} is longer than ${MAX_PROMPT_ARGUMENT} characters`);
    }
    if (value.includes("\0")) throw invalid(`argument ${name} contains a NUL character`);
  }
  for (const a of prompt.arguments) {
    if (a.required && !Object.hasOwn(args, a.name)) throw invalid(`missing argument ${a.name}`);
  }
  return args;
}

/** Runs tasks one at a time, in the order they were queued. */
function serialQueue(): {
  run<T>(task: () => Promise<T>): Promise<T>;
  idle(): Promise<void>;
} {
  let tail: Promise<void> = Promise.resolve();
  return {
    run(task) {
      const result = tail.then(task);
      tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
    idle: () => tail,
  };
}

function listedTool(t: McpTool): Record<string, unknown> {
  return {
    name: t.name,
    ...(t.title === undefined ? {} : { title: t.title }),
    description: t.description,
    inputSchema: t.inputSchema,
    ...(t.annotations === undefined ? {} : { annotations: t.annotations }),
  };
}

/**
 * The person as the factory keeps it. An address that isn't an email is a `ConfigError`, and so is
 * an empty one, blanks, an unexpanded `${…}` placeholder and `undefined` from untyped code: they
 * would otherwise count as no person, and the writes would be recorded for whoever the host's git
 * config names. The git identity counts only when the caller passes `email: null` and says why.
 */
function checkedPerson(given: McpPerson | undefined): McpPerson {
  const email: unknown = given?.email;
  if (email === null) {
    const why: unknown = (given as { readonly why?: unknown }).why;
    if (why !== "unset" && why !== "unexpanded-placeholder") {
      throw new ConfigError(
        `person: with no email, why must be "unset" or "unexpanded-placeholder", not ${JSON.stringify(why)}`,
      );
    }
    return { email: null, why };
  }
  if (typeof email !== "string") {
    throw new ConfigError(
      "person: email must be an email address, or null with the reason there is none",
    );
  }
  if (parseOnBehalfOf(email) !== email) {
    throw new ConfigError(
      `person: ${JSON.stringify(email.slice(0, 100))} is not an email address; pass email: null with the reason to use the git identity`,
    );
  }
  return { email };
}

/** What {@link createMcpServer} builds a server from. */
export interface McpServerOptions {
  /** The server's name, as `serverInfo.name` says it: `ark`, or the kind's own for a server of one. */
  readonly name: string;
  readonly version: string;
  /** The server's instructions. Each served skill is named after them. */
  readonly instructions?: string;
  /**
   * What the server serves, one spec per kind. Each keeps its own name prefix, and the specs
   * claim no name or URI twice. The repository reaches the tools through what the specs close
   * over, as it does for `serveMcp`.
   */
  readonly specs: readonly McpKindSpec[];
  /** Who this server's writes act for. Anything but an email address or `email: null` is a `ConfigError`. */
  readonly person: McpPerson;
  /** What a write is recorded under when the client sends no usable name; `null`: `mcp-client`. */
  readonly fallbackAgent: string | null;
  /** Where warnings go. Default `process.stderr`; never stdout, which a stdio server owns. */
  readonly warnings?: { write(s: string): void };
}

/** A server built by {@link createMcpServer}, connected to nothing. */
export interface McpServerHandle {
  /** Connect it to a transport, or return it from a `createMcpHandler` factory. */
  readonly server: McpServer;
  /** Settles once the calls running or queued now have finished. */
  idle(): Promise<void>;
}

/**
 * Builds one MCP server from the specs of several kinds, for one person and one fallback agent
 * name that its caller gives, and connects it to nothing. Stdio (`serveMcp`) is one caller; a host
 * that serves HTTP is another, which may build a server per request.
 *
 * It holds no state about a server or a connection (the module keeps only a cache of compiled
 * input schemas, see `validate.ts`), reads no environment and writes nothing to stdout, and it
 * never ends or changes another server: the queue that runs calls one at a time, in arrival
 * order, belongs to this server, and each call runs in a git operation of its own. It doesn't end
 * the git operation it is built in, because that one isn't its to end (`serveMcp`'s process owns
 * its own).
 *
 * Tool input is checked against the tool's schema, a tool's document is its `structuredContent`,
 * and errors become `isError` results with `ark-error/v1`. Throws `InvalidArgumentError` before
 * returning for a bad spec, a name two specs claim, or a tool whose name doesn't start with its
 * spec's prefix, and `ConfigError` for a person that isn't an email address.
 */
export async function createMcpServer(o: McpServerOptions): Promise<McpServerHandle> {
  if (!SERVER_NAME.test(o.name)) {
    throw new InvalidArgumentError(`MCP server name ${JSON.stringify(o.name)} is invalid`);
  }
  const person = checkedPerson(o.person);
  const claims: Claims = { names: new Map(), uris: new Map() };
  const checked = o.specs.map((spec) => ({ spec, ...checkSpec(spec, claims) }));
  const warnings = o.warnings ?? process.stderr;
  const tools = new Map(o.specs.flatMap((s) => s.tools).map((t) => [t.name, t]));
  const validators = new Map(checked.flatMap((c) => [...c.validators]));
  const unavailable: Record<string, string> = Object.assign(
    {},
    ...o.specs.map((s) => s.unavailable ?? {}),
  );
  const queue = serialQueue();
  const skills: readonly McpSkill[] = o.specs.flatMap((s) => s.skills ?? []);
  // Ours are the only resource handlers (the SDK's give way to them), so the SKILL.md files are
  // read here too, as ordinary resources, from the text the catalog was built from. They stay
  // out of resources/list: a client that ignores the extension sees the resources it saw before.
  const catalog = skills.length === 0 ? null : await skillCatalog(skills);
  const resources: readonly McpResource[] = o.specs.flatMap((s) => s.resources ?? []);
  const skillFiles = catalog === null ? [] : skillResources(skills, catalog);
  const resourceTemplates: readonly McpResourceTemplate[] = o.specs.flatMap(
    (s) => s.resourceTemplates ?? [],
  );
  const templates = checked.flatMap((c) => c.templates);
  const prompts: readonly McpPrompt[] = o.specs.flatMap((s) => s.prompts ?? []);
  const instructions =
    skills.length === 0
      ? o.instructions
      : [o.instructions, skillInstructions(skills)].filter((t) => t !== undefined).join(" ");
  const fail = { server: o.name, stderr: warnings };

  const mcp = new McpServer(
    { name: o.name, version: o.version },
    {
      // No server here pushes list changes, and the SDK would otherwise say it does.
      capabilities: {
        tools: { listChanged: false },
        ...(resources.length > 0 || resourceTemplates.length > 0 || skills.length > 0
          ? { resources: { listChanged: false } }
          : {}),
        ...(prompts.length > 0 ? { prompts: { listChanged: false } } : {}),
      },
      ...(instructions === undefined ? {} : { instructions }),
      ...(catalog === null ? {} : { extensions: [catalog] }),
    },
  );
  const server = mcp.server;
  const context = (): McpContext => {
    const client = server.getClientVersion();
    return {
      client: client === undefined ? null : { name: client.name, version: client.version },
      person,
      fallbackAgent: o.fallbackAgent,
    };
  };

  server.setRequestHandler("tools/list", async () => ({
    tools: [...tools.values()].map(listedTool) as never,
  }));
  server.setRequestHandler("tools/call", (req) =>
    queue.run(() =>
      withNewGitOperation(async () => {
        const { name } = req.params;
        const tool = tools.get(name);
        if (tool === undefined) {
          const reason = Object.hasOwn(unavailable, name) ? unavailable[name] : undefined;
          throw new ProtocolError(
            ProtocolErrorCode.InvalidParams,
            reason === undefined ? `unknown tool ${name}` : `${name} is not available: ${reason}`,
          );
        }
        const input = (req.params.arguments ?? {}) as Record<string, JsonValue>;
        const validate = validators.get(name);
        if (validate !== undefined && !validate(input)) {
          const message = formatInputErrors(tool, validate.errors ?? []);
          return errorResult(new UsageError(message), fail);
        }
        try {
          return toolResult(name, await tool.run(input, context()));
        } catch (err) {
          return errorResult(err, fail);
        }
      }),
    ),
  );

  if (resources.length > 0 || resourceTemplates.length > 0 || skills.length > 0) {
    server.setRequestHandler("resources/list", async () => ({
      resources: resources.map((r) => ({
        uri: r.uri,
        name: r.name,
        ...(r.title === undefined ? {} : { title: r.title }),
        description: r.description,
        mimeType: r.mimeType,
      })),
    }));
    server.setRequestHandler("resources/templates/list", async () => ({
      resourceTemplates: resourceTemplates.map((r) => ({
        uriTemplate: r.uriTemplate,
        name: r.name,
        ...(r.title === undefined ? {} : { title: r.title }),
        description: r.description,
        mimeType: r.mimeType,
      })),
    }));
    server.setRequestHandler("resources/read", (req) =>
      queue.run(() =>
        withNewGitOperation(async () => {
          const { uri } = req.params;
          const notFound = () =>
            new ProtocolError(ProtocolErrorCode.InvalidParams, `resource not found: ${uri}`);
          let content: McpResourceContent | null = null;
          let mimeType = "";
          try {
            const exact = [...resources, ...skillFiles].find((r) => r.uri === uri);
            if (exact !== undefined) {
              mimeType = exact.mimeType;
              content = await exact.read(context());
            } else {
              const i = templates.findIndex((t) => t.match(uri) !== null);
              const template = resourceTemplates[i];
              if (template === undefined) throw notFound();
              mimeType = template.mimeType;
              content = await template.read(templates[i]?.match(uri) ?? {}, context());
            }
          } catch (err) {
            throw requestError(err, fail);
          }
          if (content === null) throw notFound();
          return { contents: [{ uri, mimeType, text: resourceText(content) }] };
        }),
      ),
    );
  }
  if (prompts.length > 0) {
    server.setRequestHandler("prompts/list", async () => ({
      prompts: prompts.map((p) => ({
        name: p.name,
        ...(p.title === undefined ? {} : { title: p.title }),
        description: p.description,
        arguments: p.arguments.map((a) => ({ ...a })),
      })),
    }));
    server.setRequestHandler("prompts/get", (req) =>
      queue.run(() =>
        withNewGitOperation(async () => {
          const prompt = prompts.find((p) => p.name === req.params.name);
          if (prompt === undefined) {
            throw new ProtocolError(
              ProtocolErrorCode.InvalidParams,
              `unknown prompt ${req.params.name}`,
            );
          }
          const args = promptArguments(prompt, req.params.arguments);
          let text: string;
          try {
            text = await prompt.get(args, context());
          } catch (err) {
            throw requestError(err, fail);
          }
          return {
            description: prompt.description,
            messages: [{ role: "user" as const, content: { type: "text" as const, text } }],
          };
        }),
      ),
    );
  }

  return { server: mcp, idle: queue.idle };
}
