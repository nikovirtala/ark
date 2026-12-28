import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, InvalidArgumentError, type JsonValue } from "../errors.js";
import {
  currentGitOperation,
  type GitOperation,
  liveResidentCount,
  withGitOperation,
} from "../git/operation.js";
import { PLACEHOLDER_NOTE } from "../surfaces/actor.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import { mcpAttribution } from "./attribution.js";
import { createMcpServer, type McpServerOptions } from "./create.js";
import type { McpKindSpec, McpPerson, McpTool } from "./types.js";

// The text a harness leaves in the variable when it doesn't expand it.
const PLACEHOLDER = `$${"{"}ARK_ON_BEHALF_OF}`;
const PLACEHOLDER_DEFAULT = `$${"{"}ARK_ON_BEHALF_OF:-}`;
const IDENTITY = "ledger-test@example.com";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function repo(files?: Record<string, string>): Promise<TempRepo> {
  const r = await createTempRepo(files === undefined ? {} : { files });
  cleanups.push(() => r.dispose());
  return r;
}

/** One event as a write tool records it: who it says wrote it, and for which call. */
interface Recorded {
  readonly call: string;
  readonly actor: unknown;
  readonly notes: readonly string[];
}

/** A spec whose one tool resolves the attribution as every write tool does, and records it. */
function recorder(r: TempRepo, events: Recorded[], prefix = "w"): McpKindSpec {
  const tool: McpTool = {
    name: `${prefix}_write`,
    description: "Records who wrote.",
    inputSchema: {
      type: "object",
      properties: { call: { type: "string" }, yields: { type: "integer" } },
      required: ["call"],
      additionalProperties: false,
    },
    run: async (input, ctx) => {
      const attribution = await mcpAttribution(r.git, ctx);
      // Let other connections' calls run before the event is written.
      for (let i = 0; i < Number(input.yields ?? 0); i++) await new Promise(setImmediate);
      events.push({
        call: String(input.call),
        actor: attribution.actor,
        notes: attribution.notes,
      });
      return { document: { call: input.call as JsonValue }, headers: [], text: "ok" };
    },
  };
  return { name: prefix, tools: [tool] };
}

/** A server built by the factory, connected to a client, as a host or `serveMcp` would. */
async function connect(
  o: Partial<McpServerOptions> & { readonly clientName?: string },
): Promise<Client> {
  const { clientName, ...rest } = o;
  const { server } = await createMcpServer({
    name: "ark",
    version: "1.0.0",
    specs: [],
    person: { email: null, why: "unset" },
    fallbackAgent: null,
    warnings: { write: () => {} },
    ...rest,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: clientName ?? "test-client", version: "1" });
  await client.connect(clientSide);
  cleanups.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

const write = (client: Client, call: string, yields = 0) =>
  client.callTool({ name: "w_write", arguments: { call, yields } });

describe("createMcpServer attribution", () => {
  it("records each connection's writes for its own person and agent, under concurrent calls", async () => {
    const r = await repo();
    const events: Recorded[] = [];
    const specs = [recorder(r, events)];
    const people = ["ann@example.com", "bob@example.com", "cy@example.com"];
    const clients = await Promise.all(
      people.map((email, i) =>
        connect({ specs, person: { email }, fallbackAgent: null, clientName: `client-${i}` }),
      ),
    );
    const calls: Promise<unknown>[] = [];
    for (let round = 0; round < 40; round++) {
      clients.forEach((client, i) => {
        // Different yields make the calls of different connections finish in changing orders.
        calls.push(write(client, `${i}:${round}`, (round + i * 2) % 5));
      });
    }
    await Promise.all(calls);
    expect(events).toHaveLength(120);
    for (const e of events) {
      const i = Number(e.call.split(":")[0]);
      expect(e.actor).toEqual({
        kind: "agent",
        name: `client-${i}`,
        email: null,
        agent: `client-${i}`,
        on_behalf_of: people[i],
      });
      expect(e.notes).toEqual([]);
    }
    // The calls of different connections really did interleave.
    const order = events.map((e) => e.call.split(":")[0]);
    expect(order.some((v, k) => k > 0 && v !== order[k - 1])).toBe(true);
  });

  it("records a client without a usable name under the caller's fallback agent", async () => {
    const r = await repo();
    const events: Recorded[] = [];
    const specs = [recorder(r, events)];
    const person = { email: "ann@example.com" };
    const named = await connect({ specs, person, fallbackAgent: "caller-agent", clientName: "🤖" });
    const bare = await connect({ specs, person, fallbackAgent: null, clientName: "!!!" });
    await write(named, "named");
    await write(bare, "bare");
    expect(events.map((e) => [e.call, (e.actor as { agent: string }).agent])).toEqual([
      ["named", "caller-agent"],
      ["bare", "mcp-client"],
    ]);
    expect(events[0]?.notes).toEqual([
      "the MCP client sent no usable name; recorded as agent caller-agent",
    ]);
  });

  it("ignores ARK_AGENT and ARK_ON_BEHALF_OF in the process", async () => {
    vi.stubEnv("ARK_AGENT", "env-agent");
    vi.stubEnv("ARK_ON_BEHALF_OF", "env-person@example.com");
    const r = await repo();
    const events: Recorded[] = [];
    const specs = [recorder(r, events)];
    const given = await connect({
      specs,
      person: { email: "ann@example.com" },
      fallbackAgent: "given-agent",
      clientName: "🤖",
    });
    const none = await connect({ specs, person: { email: null, why: "unset" }, clientName: "🤖" });
    await write(given, "given");
    await write(none, "none");
    expect(events.map((e) => e.actor)).toEqual([
      expect.objectContaining({ agent: "given-agent", on_behalf_of: "ann@example.com" }),
      // No person: the repository's git identity counts, not the variable.
      expect.objectContaining({ agent: "mcp-client", on_behalf_of: IDENTITY }),
    ]);
  });

  it("says why there is no person, as the notes do today", async () => {
    const r = await repo();
    const events: Recorded[] = [];
    const specs = [recorder(r, events)];
    const unset: McpPerson = { email: null, why: "unset" };
    const placeholder: McpPerson = { email: null, why: "unexpanded-placeholder" };
    await write(await connect({ specs, person: unset, clientName: "kiro" }), "unset");
    await write(await connect({ specs, person: placeholder, clientName: "kiro" }), "placeholder");
    const taken = `on_behalf_of taken from the git identity ${IDENTITY}; set ARK_ON_BEHALF_OF to name who you act for`;
    expect(events.map((e) => e.notes)).toEqual([[taken], [PLACEHOLDER_NOTE, taken]]);
  });

  it("takes the client's name from a 2026-07-28 request's envelope, and from none in the stateless 2025 era", async () => {
    const r = await repo();
    const events: Recorded[] = [];
    const handler = createMcpHandler(
      async () =>
        (
          await createMcpServer({
            name: "ark",
            version: "1.0.0",
            specs: [recorder(r, events)],
            person: { email: "ann@example.com" },
            fallbackAgent: "host-agent",
            warnings: { write: () => {} },
          })
        ).server,
    );
    cleanups.push(() => handler.close());
    const post = (headers: Record<string, string>, params: Record<string, unknown>) =>
      handler.fetch(
        new Request("http://mcp.invalid/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            ...headers,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }),
        }),
      );
    const args = { name: "w_write", arguments: { call: "x" } };
    const modern = await post(
      { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "w_write" },
      {
        ...args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "envelope-client", version: "3" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    );
    expect(modern.status).toBe(200);
    // A 2025-era request carries no client of its own: initialize reached another server.
    const legacy = await post({ "mcp-protocol-version": "2025-11-25" }, args);
    expect(legacy.status).toBe(200);
    expect(events.map((e) => (e.actor as { agent: string }).agent)).toEqual([
      "envelope-client",
      "host-agent",
    ]);
  });
});

describe("createMcpServer refusals", () => {
  const tool = (name: string): McpTool => ({
    name,
    description: "d",
    inputSchema: { type: "object", additionalProperties: false },
    run: async () => ({ document: {}, headers: [], text: "" }),
  });
  const build = (specs: readonly McpKindSpec[], more: Partial<McpServerOptions> = {}) =>
    createMcpServer({
      name: "ark",
      version: "1",
      specs,
      person: { email: null, why: "unset" },
      fallbackAgent: null,
      ...more,
    });

  it("refuses a name that two specs claim", async () => {
    // `ark_x_get` starts with both prefixes: `ark` and `ark-x` (hyphens become `_`).
    const two = [
      { name: "ark", tools: [tool("ark_x_get")] },
      { name: "ark-x", tools: [tool("ark_x_get")] },
    ];
    const err = await build(two).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidArgumentError);
    expect((err as Error).message).toBe("ark_x_get is claimed by two specs: ark and ark-x");
  });

  it.each<[string, McpKindSpec[], RegExp]>([
    [
      "an unavailable tool one spec lists",
      [
        { name: "ark", tools: [tool("ark_x_get")] },
        { name: "ark-x", tools: [], unavailable: { ark_x_get: "off" } },
      ],
      /ark_x_get is claimed by two specs/,
    ],
    [
      "a prompt that is another spec's tool",
      [
        { name: "ark", tools: [tool("ark_x_get")] },
        {
          name: "ark-x",
          tools: [],
          prompts: [{ name: "ark_x_get", description: "d", arguments: [], get: async () => "" }],
        },
      ],
      /ark_x_get is claimed by two specs/,
    ],
    [
      "a resource URI",
      [1, 2].map((i) => ({
        name: `k${i}`,
        tools: [],
        resources: [
          {
            uri: "k://index",
            name: `i${i}`,
            description: "d",
            mimeType: "text/plain",
            read: async () => ({ header: null, text: "" }),
          },
        ],
      })),
      /resource k:\/\/index is claimed by two specs: k1 and k2/,
    ],
    [
      "a skill name",
      [1, 2].map((i) => ({
        name: `k${i}`,
        tools: [],
        skills: [{ name: "same", text: "---\nname: same\ndescription: d\n---\n" }],
      })),
      /resource skill:\/\/same\/SKILL.md is claimed by two specs: k1 and k2/,
    ],
  ])("refuses %s that two specs claim", async (_, specs, message) => {
    await expect(build(specs)).rejects.toThrow(message);
  });

  it("refuses a tool whose name doesn't start with its spec's prefix", async () => {
    const err = await build([{ name: "foo", tools: [tool("bar_get")] }]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvalidArgumentError);
    expect((err as Error).message).toBe(
      'foo: tool name "bar_get" must match ^foo_[a-z][a-z0-9_]{0,47}$',
    );
  });

  it("refuses a name a spec claims twice, and a bad server name", async () => {
    await expect(build([{ name: "foo", tools: [tool("foo_a"), tool("foo_a")] }])).rejects.toThrow(
      "foo: foo_a is defined twice",
    );
    await expect(build([], { name: "Ark" })).rejects.toThrow('MCP server name "Ark" is invalid');
  });

  it("refuses a person that isn't an email address, and every empty one", async () => {
    const untyped = (email: unknown, why?: unknown): McpPerson =>
      ({ email, ...(why === undefined ? {} : { why }) }) as McpPerson;
    const refused: [string, McpPerson][] = [
      ["a word", { email: "niko" }],
      ["an empty string", { email: "" }],
      ["blanks", { email: "   " }],
      ["a placeholder", { email: PLACEHOLDER }],
      ["a placeholder with a default", { email: PLACEHOLDER_DEFAULT }],
      ["an address with blanks around it", { email: " ann@example.com " }],
      ["undefined", untyped(undefined)],
      ["a number", untyped(42)],
      ["no person at all", undefined as unknown as McpPerson],
      ["no email and no reason", untyped(null)],
      ["no email and another reason", untyped(null, "whatever")],
    ];
    for (const [what, person] of refused) {
      const err = await build([], { person }).catch((e: unknown) => e);
      expect(err, what).toBeInstanceOf(ConfigError);
    }
    // The message names the way out.
    await expect(build([], { person: { email: "" } })).rejects.toThrow(
      'person: "" is not an email address; pass email: null with the reason',
    );
  });

  it("builds with an address, or with no email and the reason", async () => {
    await expect(build([], { person: { email: "ann@example.com" } })).resolves.toBeDefined();
    for (const why of ["unset", "unexpanded-placeholder"] as const) {
      await expect(build([], { person: { email: null, why } })).resolves.toBeDefined();
    }
  });

  it("builds a server from no spec, and from the same spec twice, without serving", async () => {
    const spec = { name: "foo", tools: [tool("foo_a")] };
    await expect(build([])).resolves.toBeDefined();
    const a = await build([spec]);
    const b = await build([spec]);
    expect(a.server).not.toBe(b.server);
  });
});

describe("createMcpServer isolation", () => {
  const gated = (name: string, started: () => void, gate: Promise<void>): McpKindSpec => ({
    name,
    tools: [
      {
        name: `${name}_wait`,
        description: "Waits for the gate.",
        inputSchema: { type: "object", additionalProperties: false },
        run: async () => {
          started();
          await gate;
          return { document: {}, headers: [], text: "" };
        },
      },
    ],
  });

  it("gives each server its own queue: a call waiting on one doesn't hold up another", async () => {
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const a = await connect({ specs: [gated("a", () => started.resolve(), gate.promise)] });
    const b = await connect({ specs: [gated("b", () => {}, Promise.resolve())] });
    const blocked = a.callTool({ name: "a_wait", arguments: {} });
    await started.promise;
    // The queue of `a` holds its call; `b` answers meanwhile.
    await b.callTool({ name: "b_wait", arguments: {} });
    gate.resolve();
    await blocked;
  });

  it("runs the calls of one server one at a time, in order, whichever spec they belong to", async () => {
    const log: string[] = [];
    const slow = (name: string): McpKindSpec => ({
      name,
      tools: [
        {
          name: `${name}_run`,
          description: "d",
          inputSchema: { type: "object", additionalProperties: false },
          run: async () => {
            log.push(`start ${name}`);
            for (let i = 0; i < 5; i++) await new Promise(setImmediate);
            log.push(`end ${name}`);
            return { document: {}, headers: [], text: "" };
          },
        },
      ],
    });
    const client = await connect({ specs: [slow("a"), slow("b")] });
    await Promise.all([
      client.callTool({ name: "a_run", arguments: {} }),
      client.callTool({ name: "b_run", arguments: {} }),
      client.callTool({ name: "a_run", arguments: {} }),
    ]);
    expect(log).toEqual(["start a", "end a", "start b", "end b", "start a", "end a"]);
  });

  it("runs each call in a git operation of its own and leaves the one it is built in alone", async () => {
    const r = await repo({ "a.txt": "a\n" });
    const seen: (GitOperation | null)[] = [];
    const spec: McpKindSpec = {
      name: "g",
      tools: [
        {
          name: "g_op",
          description: "d",
          inputSchema: { type: "object", additionalProperties: false },
          run: async () => {
            seen.push(currentGitOperation());
            return { document: {}, headers: [], text: "" };
          },
        },
      ],
    };
    await withGitOperation(async () => {
      const outer = currentGitOperation();
      await r.git.resolveCommit("HEAD"); // the outer operation now holds a resident
      expect(outer?.residentCount).toBe(1);
      const one = await connect({ specs: [spec] });
      const two = await connect({ specs: [spec] });
      await Promise.all([
        one.callTool({ name: "g_op", arguments: {} }),
        two.callTool({ name: "g_op", arguments: {} }),
        one.callTool({ name: "g_op", arguments: {} }),
      ]);
      // serveMcp ends the outer operation's generation, because its process is the server's. A
      // server built inside a host's operation, for one request, must not.
      expect(outer?.residentCount).toBe(1);
      expect(outer?.closed).toBe(false);
      expect(liveResidentCount()).toBe(1);
      expect(seen).toHaveLength(3);
      expect(new Set(seen).size).toBe(3);
      expect(seen).not.toContain(outer);
      expect(seen).not.toContain(null);
    });
    expect(liveResidentCount()).toBe(0);
  });

  it("writes nothing to stdout, and its warnings go where it was told", async () => {
    const stdout = vi.spyOn(process.stdout, "write");
    cleanups.push(async () => stdout.mockRestore());
    const warnings: string[] = [];
    const bug: McpKindSpec = {
      name: "b",
      tools: [
        {
          name: "b_bug",
          description: "d",
          inputSchema: { type: "object", additionalProperties: false },
          run: async () => {
            throw new Error("oops");
          },
        },
      ],
    };
    const client = await connect({
      specs: [bug],
      warnings: { write: (s) => void warnings.push(s) },
    });
    const result = await client.callTool({ name: "b_bug", arguments: {} });
    expect(result.isError).toBe(true);
    expect(warnings.join("")).toContain("ark: internal error: oops");
    expect(stdout).not.toHaveBeenCalled();
  });
});
