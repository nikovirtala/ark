import { parseOnBehalfOf, UsageError } from "@nikovirtala/ledger";
import {
  createMcpServer,
  fallbackAgentFromEnv,
  type McpKindSpec,
  type McpPerson,
  type McpServeOptions,
  type McpServerHandle,
  personFromEnv,
  serveMcpHandle,
} from "@nikovirtala/ledger/mcp";
import { KINDS } from "../kinds.js";
import { kindsPresent } from "../kinds-present.js";

/** What `createArkMcpServer` builds one connection's server from. */
export interface ArkMcpOptions {
  /** The repository: the folder the server's git runs in, and every tool call reads from. */
  readonly cwd: string;
  /** The server's version, which each served skill is served at (ARK-19). */
  readonly version: string;
  /** Who this connection's writes act for, as its caller gives it (ARK-31). */
  readonly person: McpPerson;
  /** What a write is recorded under when the client sends no usable name; `null`: `mcp-client`. */
  readonly fallbackAgent: string | null;
  /**
   * The environment git runs with (the variables of its isolation, a test's identity), over
   * `process.env`. `ARK_AGENT` and `ARK_ON_BEHALF_OF` are removed from it, so nothing a git hook
   * or a write does reads who the process runs for instead of who the connection is for.
   */
  readonly gitEnv?: NodeJS.ProcessEnv;
  /** Where startup warnings go. Default `process.stderr`; never stdout, which stdio owns. */
  readonly warnings?: { write(s: string): void };
}

/** `ark adr init and ark issues init`, from the list of kinds. */
function initCommands(): string {
  const commands = KINDS.map((k) => k.initCommand);
  return commands.length < 2
    ? commands.join("")
    : `${commands.slice(0, -1).join(", ")} and ${commands.at(-1)}`;
}

/** The environment of git: `gitEnv` without the two variables that say who acts. */
function gitEnvOf(gitEnv: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv {
  // A key set to `undefined` is removed from `process.env` by git's merge, not just left out.
  return { ...gitEnv, ARK_AGENT: undefined, ARK_ON_BEHALF_OF: undefined };
}

/**
 * Builds one MCP server for one connection (ARK-29 to ARK-31): the kinds that the repository at
 * `o.cwd` has, read once now, each as that kind's own server builds its part (`adr mcp` and
 * `issues mcp` use the same code), under one name. A kind it doesn't have is never opened and
 * adds no tool, prompt, resource or skill (ARK-18). It reads no environment variable: the person
 * and the agent name are the caller's, so a host that mounts it for many people builds one per
 * connection. stdio is one caller (`serveArkMcp`); a host of `createMcpHandler` is another.
 *
 * Throws `NotARepositoryError` outside a git repository, `UsageError` naming the commands that
 * start a log when the repository has none (ARK-46), `ConfigError` for a config of a present kind
 * that is invalid, and `ConfigError` for a person that isn't an email address.
 */
export async function createArkMcpServer(o: ArkMcpOptions): Promise<McpServerHandle> {
  const env = gitEnvOf(o.gitEnv);
  const present = await kindsPresent(o.cwd, { env });
  if (present.length === 0) {
    throw new UsageError(
      `this repository has no ${KINDS.map((k) => k.name).join(" or ")} log; start one with ${initCommands()}`,
    );
  }
  const warnings = o.warnings ?? process.stderr;
  const specs: McpKindSpec[] = [];
  const instructions: string[] = [];
  for (const kind of present) {
    const part = await kind.loadMcpSpec({ cwd: o.cwd, env, serverCommand: "ark mcp" });
    specs.push(part.spec);
    instructions.push(part.instructions);
    for (const w of part.warnings) warnings.write(w);
  }
  return createMcpServer({
    name: "ark",
    version: o.version,
    instructions: instructions.join(" "),
    specs,
    person: o.person,
    fallbackAgent: o.fallbackAgent,
    warnings,
  });
}

/**
 * `ark mcp`: serves the repository's kinds over stdio until the client goes. Checks
 * `ARK_ON_BEHALF_OF` first, so a bad address exits 2 before anything is opened. This is the only
 * place under `mcp/` that reads `ARK_AGENT` and `ARK_ON_BEHALF_OF`: once, from `o.env`, to give the
 * connection its person and its fallback agent name.
 */
export async function serveArkMcp(o: {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly version: string;
  readonly stderr: { write(s: string): void };
  readonly transport?: McpServeOptions["transport"];
}): Promise<void> {
  parseOnBehalfOf(o.env.ARK_ON_BEHALF_OF);
  const handle = await createArkMcpServer({
    cwd: o.cwd,
    version: o.version,
    person: personFromEnv(o.env),
    fallbackAgent: fallbackAgentFromEnv(o.env),
    gitEnv: o.env,
    warnings: o.stderr,
  });
  await serveMcpHandle(handle, {
    name: "ark",
    stderr: o.stderr,
    ...(o.transport === undefined ? {} : { transport: o.transport }),
  });
}
