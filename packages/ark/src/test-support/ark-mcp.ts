/**
 * Test-only helpers for `ark mcp` (and `createArkMcpServer`): a repository with both kinds, a copy
 * of it for each test, and a client connected to the server over any of its three transports: in
 * memory, real stdio to a built `ark` binary (any binary: `bin`), and the MCP SDK's HTTP handler.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { GIT_ENV_ISOLATION } from "@nikovirtala/ledger";
import { createMcpHandler, fallbackAgentFromEnv, personFromEnv } from "@nikovirtala/ledger/mcp";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { createArkMcpServer, serveArkMcp } from "../mcp/server.js";

/**
 * The binaries the tests run: the workspace build, or, for `PACKED_ARK_BIN`, `PACKED_ADR_BIN` and
 * `PACKED_ISSUES_BIN`, the ones of the packed package installed outside the workspace
 * (scripts/test-packed.mjs, ark-package/3.7). With `PACKED_ARK_BIN` set, a connection that names no
 * transport goes over stdio to that binary instead of in memory, so the tests that ask a server
 * something ask the installed one. (Not named `ARK_…`: a test checks that git's hooks see no such variable.)
 */
const built = (name: string, env: string | undefined) =>
  env !== undefined && env !== ""
    ? env
    : fileURLToPath(new URL(`../../dist/${name}`, import.meta.url));
export const ARK_BIN = built("ark.js", process.env.PACKED_ARK_BIN);
export const ADR_BIN = built("cli.js", process.env.PACKED_ADR_BIN);
export const ISSUES_BIN = built("issues-cli.js", process.env.PACKED_ISSUES_BIN);
const INSTALLED = (process.env.PACKED_ARK_BIN ?? "") !== "";
export const { version: ARK_VERSION } = createRequire(import.meta.url)("../../package.json") as {
  version: string;
};

/** `path`, or an error telling the developer to build first. */
export function requireBuilt(path: string): string {
  if (!existsSync(path)) throw new Error(`${path} is missing; run \`pnpm build\` first`);
  return path;
}

/** A repository a test works in: its folder and the hermetic environment its git runs with. */
export interface Repo {
  readonly root: string;
  readonly env: NodeJS.ProcessEnv;
}

/** The people an agent can act for (design: the own-proposal rule). */
export const ALICE = { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: "alice@example.com" };
export const ALICE_OTHER_AGENT = { ARK_AGENT: "agent-b", ARK_ON_BEHALF_OF: "alice@example.com" };
export const BOB = { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: "bob@example.com" };

export const ADR_CONFIG = "docs/adr/adr.toml";
export const ISSUES_CONFIG = "docs/issues/issues.toml";

/** The text of `adr.toml` with the policies given (the defaults for what isn't). */
export function adrToml(p: {
  readonly accept_requires_human?: boolean;
  readonly mcp_can_decide?: boolean;
}): string {
  const lines = Object.entries(p).map(([k, v]) => `${k} = ${v}`);
  return `[policy]\nauto_commit = true\n${lines.join("\n")}${lines.length > 0 ? "\n" : ""}`;
}

/** The text of `issues.toml` with the policies given (the defaults for what isn't). */
export function issuesToml(p: {
  readonly mcp_can_close?: boolean;
  readonly close_requires_human?: boolean;
}): string {
  const lines = Object.entries(p).map(([k, v]) => `${k} = ${v}`);
  return `[policy]\nauto_commit = true\n${lines.join("\n")}${lines.length > 0 ? "\n" : ""}`;
}

/** Writes `files` into `repo`, committing them. */
export async function commitFiles(
  repo: TempRepo,
  files: Readonly<Record<string, string>>,
  message = "chore: write config",
): Promise<void> {
  await repo.writeFiles(files);
  await repo.stage(...Object.keys(files));
  await repo.commit(message);
}

/** A copy of `base` (its files and its history) for one test; `dispose` removes it. */
export async function copyRepo(base: Repo): Promise<Repo & { dispose(): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "ark-mcp-"));
  const root = join(dir, "repo");
  await cp(base.root, root, { recursive: true, verbatimSymlinks: true });
  return { root, env: base.env, dispose: () => rm(dir, { recursive: true, force: true }) };
}

/** Runs the built `ark` (or `bin`) with `args` in `repo`, with `env` over the repo's environment. */
export function runArkCli(
  repo: Repo,
  args: readonly string[],
  o: { readonly env?: NodeJS.ProcessEnv; readonly bin?: string; readonly input?: string } = {},
) {
  const r = spawnSync(process.execPath, [requireBuilt(o.bin ?? ARK_BIN), ...args], {
    cwd: repo.root,
    env: spawnEnv(repo, o.env),
    encoding: "utf8",
    input: o.input ?? "",
  });
  if (r.error !== undefined) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** A registry address that refuses every connection, for the tests that don't test the check. */
export const NO_REGISTRY = "http://127.0.0.1:1";

/** The environment to spawn a process on `repo` with: the repo's, and no agent unless `env` says. */
export function spawnEnv(repo: Repo, env: NodeJS.ProcessEnv = {}): Record<string, string> {
  const merged: NodeJS.ProcessEnv = {
    ...process.env,
    ...repo.env,
    ARK_AGENT: undefined,
    ARK_ON_BEHALF_OF: undefined,
    VISUAL: undefined,
    EDITOR: undefined,
    // Nothing a test starts asks the real registry: a closed port answers at once.
    ARK_REGISTRY_URL: NO_REGISTRY,
    ...env,
  };
  return Object.fromEntries(
    Object.entries(merged).filter((e): e is [string, string] => e[1] !== undefined),
  );
}

/** What a test gets from `connect`. */
export interface Connection {
  readonly client: Client;
  /** What the server wrote to stderr so far (warnings). */
  stderr(): string;
  close(): Promise<void>;
}

export type TransportName = "memory" | "stdio" | "http";

export interface ConnectOptions {
  /** Default `memory`, `stdio` when the tests run the installed package (`PACKED_ARK_BIN`). */
  readonly transport?: TransportName;
  /** `ARK_AGENT` and `ARK_ON_BEHALF_OF` as the caller gives them; `undefined` removes one. */
  readonly env?: NodeJS.ProcessEnv;
  /** The MCP client's name; default `mcp-test`. */
  readonly clientName?: string;
  /** The `ark` to start over stdio; default the workspace build. */
  readonly bin?: string;
  /** The server's version; default the package's. */
  readonly version?: string;
}

/**
 * Connects an SDK client to `ark mcp` of `repo`. All three transports give the server the same
 * caller: stdio reads `env` as the binary does; memory goes through `serveArkMcp` with it; HTTP
 * is mounted as a host would, with the person and the agent name taken from `env` by the host.
 */
export async function connect(repo: Repo, o: ConnectOptions = {}): Promise<Connection> {
  const kind = o.transport ?? (INSTALLED ? "stdio" : "memory");
  const version = o.version ?? ARK_VERSION;
  const client = new Client({ name: o.clientName ?? "mcp-test", version: "1" });
  let stderr = "";
  const sink = {
    write: (s: string) => {
      stderr += s;
    },
  };
  const caller = { ARK_AGENT: undefined, ARK_ON_BEHALF_OF: undefined, ...o.env };
  if (kind === "stdio") {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [requireBuilt(o.bin ?? ARK_BIN), "mcp"],
      cwd: repo.root,
      env: spawnEnv(repo, caller),
      stderr: "pipe",
    });
    transport.stderr?.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    await client.connect(transport);
    return { client, stderr: () => stderr, close: () => client.close() };
  }
  // git merges this over `process.env`, so a deleted GIT_DIR would come back from it.
  const gitEnv: NodeJS.ProcessEnv = { ...repo.env, ...GIT_ENV_ISOLATION };
  if (kind === "http") {
    const handler = createMcpHandler(
      async () =>
        (
          await createArkMcpServer({
            cwd: repo.root,
            version,
            person: personFromEnv(caller),
            fallbackAgent: fallbackAgentFromEnv(caller),
            gitEnv,
            warnings: sink,
            versionCheck: false,
          })
        ).server,
    );
    const transport = new StreamableHTTPClientTransport(new URL("http://mcp.invalid/mcp"), {
      fetch: (input, init) => handler.fetch(new Request(input, init)),
    });
    await client.connect(transport);
    return {
      client,
      stderr: () => stderr,
      async close() {
        await client.close();
        await handler.close();
      },
    };
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const served = serveArkMcp({
    cwd: repo.root,
    env: { ...gitEnv, ...caller },
    version,
    stderr: sink,
    transport: serverSide,
    versionCheck: false,
  });
  // A server that fails to start rejects `served` before the client has anything to connect to.
  await Promise.race([client.connect(clientSide), served]);
  return {
    client,
    stderr: () => stderr,
    async close() {
      await client.close();
      await served;
    },
  };
}

/** The `McpError` that `p` rejects with. */
export async function mcpError(p: Promise<unknown>): Promise<McpError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof McpError)) throw new Error(`expected an McpError, got ${String(err)}`);
  return err;
}

export const structured = (r: unknown) =>
  (r as { structuredContent: Record<string, unknown> }).structuredContent;
export const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]?.text ?? "";
export const isError = (r: unknown) => (r as { isError?: boolean }).isError === true;

/** The names of the tools a client lists. */
export async function toolNames(client: Client): Promise<string[]> {
  return (await client.listTools()).tools.map((t) => t.name);
}
