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
import { startVersionCheck, type VersionChecker } from "./version-check.js";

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
  /**
   * The check against npm's `latest`, which starts with the server and says in a tool's answer
   * when the server is behind (ARK-43). Off unless given: omitted or `false` makes no request, so
   * a host that builds a server per request (`createMcpHandler`) sends nothing. `registryUrl` is
   * the caller's: this file's factory reads no environment, `serveArkMcp` turns the check on and
   * passes `ARK_REGISTRY_URL`. `pinned` is read from the repository when it isn't given.
   */
  readonly versionCheck?: ArkVersionCheckOptions | false;
}

/** What `versionCheck` takes. */
export interface ArkVersionCheckOptions {
  /** The registry's base address; default `https://registry.npmjs.org`. */
  readonly registryUrl?: string;
  /** Whether the repository pins an exact version; default: read from the repository. */
  readonly pinned?: boolean;
  /** Replaces `fetch`, for a test. */
  readonly fetch?: typeof globalThis.fetch;
  /** How long the registry has to answer; default 5000. */
  readonly timeoutMs?: number;
}

/** A server built by {@link createArkMcpServer}. */
export interface ArkMcpServerHandle extends McpServerHandle {
  /** Settles once the check against `latest` is over (never rejects); at once when it is off. */
  versionCheckSettled(): Promise<void>;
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
export async function createArkMcpServer(o: ArkMcpOptions): Promise<ArkMcpServerHandle> {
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
  const check = await startCheck(o, env);
  let handle: McpServerHandle;
  try {
    handle = await createMcpServer({
      name: "ark",
      version: o.version,
      instructions: instructions.join(" "),
      specs: check === null ? specs : specs.map((s) => withNotice(s, check)),
      person: o.person,
      fallbackAgent: o.fallbackAgent,
      warnings,
    });
  } catch (err) {
    check?.abort();
    throw err;
  }
  if (check !== null) abortOnClose(handle, check);
  return Object.assign(handle, {
    versionCheckSettled: () => check?.settled ?? Promise.resolve(),
  });
}

/** Starts the check against `latest`, or `null` when it is off. Nothing here waits for it. */
async function startCheck(
  o: ArkMcpOptions,
  env: NodeJS.ProcessEnv,
): Promise<VersionChecker | null> {
  if (o.versionCheck === undefined || o.versionCheck === false) return null;
  const c = o.versionCheck;
  // Loaded here, so its code stays out of the chunks of everything that doesn't check.
  const pinned = c.pinned ?? (await (await import("./pinned.js")).isPinned(o.cwd, { env }));
  return startVersionCheck(o.version, {
    pinned,
    ...(c.registryUrl === undefined ? {} : { registryUrl: c.registryUrl }),
    ...(c.fetch === undefined ? {} : { fetch: c.fetch }),
    ...(c.timeoutMs === undefined ? {} : { timeoutMs: c.timeoutMs }),
  });
}

/** `spec` whose tools end their readable text with the notice, when there is one. The document stays as it is (ADR-0012). */
function withNotice(spec: McpKindSpec, check: VersionChecker): McpKindSpec {
  return {
    ...spec,
    tools: spec.tools.map((tool) => ({
      ...tool,
      async run(input, ctx) {
        const res = await tool.run(input, ctx);
        const note = check.notice();
        if (note === null) return res;
        // The headers end in a newline; without text and headers the line stands alone.
        const text =
          res.text !== "" ? `${res.text}\n\n${note}` : res.headers.length > 0 ? `\n${note}` : note;
        return { ...res, text };
      },
    })),
  };
}

/**
 * Ends the request when the connection closes. `serveMcpHandle` sets `onclose` itself, after the
 * handle is built, so this makes the property one that runs both: whoever assigns it later is
 * still called, after the abort.
 */
function abortOnClose(handle: McpServerHandle, check: VersionChecker): void {
  const protocol = handle.server.server;
  let assigned: (() => void) | undefined;
  Object.defineProperty(protocol, "onclose", {
    configurable: true,
    enumerable: true,
    get: () => () => {
      check.abort();
      assigned?.();
    },
    set: (fn: (() => void) | undefined) => {
      assigned = fn;
    },
  });
}

/**
 * `ark mcp`: serves the repository's kinds over stdio until the client goes. Checks
 * `ARK_ON_BEHALF_OF` first, so a bad address exits 2 before anything is opened. This is the only
 * place under `mcp/` that reads `ARK_AGENT` and `ARK_ON_BEHALF_OF`: once, from `o.env`, to give the
 * connection its person and its fallback agent name. `ARK_REGISTRY_URL` (the registry the check
 * against `latest` asks, `https://registry.npmjs.org` when unset, `off` for none) is read here too, from `o.env`.
 */
export async function serveArkMcp(o: {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly version: string;
  readonly stderr: { write(s: string): void };
  readonly transport?: McpServeOptions["transport"];
  /** `ARK_REGISTRY_URL` of `env` is the registry unless this names one; `false` or `off`: no check. */
  readonly versionCheck?: ArkVersionCheckOptions | false;
}): Promise<void> {
  parseOnBehalfOf(o.env.ARK_ON_BEHALF_OF);
  const handle = await createArkMcpServer({
    cwd: o.cwd,
    version: o.version,
    person: personFromEnv(o.env),
    fallbackAgent: fallbackAgentFromEnv(o.env),
    gitEnv: o.env,
    warnings: o.stderr,
    versionCheck: versionCheckOf(o.env, o.versionCheck),
  });
  await serveMcpHandle(handle, {
    name: "ark",
    stderr: o.stderr,
    ...(o.transport === undefined ? {} : { transport: o.transport }),
  });
}

/**
 * The check's options for `ark mcp`: on, with the registry from `ARK_REGISTRY_URL` when the caller
 * names none, and off (no request at all) for `ARK_REGISTRY_URL=off` or a caller's `false`.
 */
function versionCheckOf(
  env: NodeJS.ProcessEnv,
  given: ArkVersionCheckOptions | false | undefined,
): ArkVersionCheckOptions | false {
  const fromEnv = (env.ARK_REGISTRY_URL ?? "").trim();
  if (given === false || fromEnv.toLowerCase() === "off") return false;
  if (given?.registryUrl !== undefined || fromEnv === "") return given ?? {};
  return { ...given, registryUrl: fromEnv };
}
