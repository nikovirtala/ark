import type { McpServer, Transport } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { invalidateGitOperation } from "../git/operation.js";
import { isUnexpandedPlaceholder } from "../surfaces/actor.js";
import { createMcpServer } from "./create.js";
import type { McpPerson, McpServeOptions, McpServerSpec } from "./types.js";

/**
 * Who `ARK_ON_BEHALF_OF` names, as `createMcpServer` takes it: the trimmed value, or nothing with
 * the reason. The value isn't checked here; the factory refuses one that isn't an email address.
 */
function personFromEnv(env: NodeJS.ProcessEnv): McpPerson {
  const value = (env.ARK_ON_BEHALF_OF ?? "").trim();
  if (value === "") return { email: null, why: "unset" };
  if (isUnexpandedPlaceholder(value)) return { email: null, why: "unexpanded-placeholder" };
  return { email: value };
}

/**
 * Serves `spec` as an MCP server over stdio until stdin ends or the transport closes: the stdio
 * caller of `createMcpServer`, and the only place under `mcp/` that reads `ARK_AGENT` and
 * `ARK_ON_BEHALF_OF`. They are read once, from `o.env`, and passed on. Throws
 * `InvalidArgumentError` for a bad spec before serving.
 */
export async function serveMcp(spec: McpServerSpec, o: McpServeOptions = {}): Promise<void> {
  const env = o.env ?? process.env;
  const stderr = o.stderr ?? process.stderr;
  const fallback = (env.ARK_AGENT ?? "").trim();
  const { server, idle } = await createMcpServer({
    name: spec.name,
    version: spec.version,
    ...(spec.instructions === undefined ? {} : { instructions: spec.instructions }),
    specs: [spec],
    person: personFromEnv(env),
    fallbackAgent: fallback === "" ? null : fallback,
    warnings: stderr,
  });
  // Each request runs in its own git operation, even under a CLI command's (`issues mcp`). End
  // the outer operation's generation here, so its resident processes exit instead of idling. This
  // process serves this one server, so the outer operation is its own to end; the factory leaves
  // it alone, as a host that builds a server per request must.
  invalidateGitOperation();
  await serve(server, idle, { stderr, name: spec.name, transport: o.transport });
}

/** Connects and waits until the client goes away, then closes after the running request. */
async function serve(
  mcp: McpServer,
  idle: () => Promise<void>,
  o: {
    readonly stderr: { write(s: string): void };
    readonly name: string;
    readonly transport: Transport | undefined;
  },
): Promise<void> {
  const { promise: ended, resolve: end } = Promise.withResolvers<void>();
  mcp.server.onclose = () => end();
  mcp.server.onerror = (err) => o.stderr.write(`${o.name}: warning: ${err.message}\n`);
  if (o.transport === undefined) {
    const handle = serveStdio(() => mcp, {
      onerror: (err) => o.stderr.write(`${o.name}: warning: ${err.message}\n`),
    });
    process.stdin.once("end", () => end());
    process.stdin.once("close", () => end());
    await ended;
    await idle();
    await handle.close();
    return;
  }
  await mcp.connect(o.transport);
  await ended;
  await idle();
  await mcp.close();
}
