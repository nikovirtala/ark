import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { afterEach, expect, it } from "vitest";
import { createMcpServer } from "./create.js";
import { EXAMPLE_MCP_SERVER, exampleMcpSpecs } from "./example-specs.js";

// The built entry and the example specs, run by a child process that serves them over real stdio.
const MCP = new URL("../../dist/mcp.js", import.meta.url);
const SPECS = new URL("./example-specs.ts", import.meta.url);

const CHILD = `
const { createMcpServer } = await import(process.env.MCP_URL);
const { serveStdio } = await import("@modelcontextprotocol/server/stdio");
const { exampleMcpSpecs, EXAMPLE_MCP_SERVER } = await import(process.env.SPECS_URL);
const { server, idle } = await createMcpServer({
  ...EXAMPLE_MCP_SERVER,
  specs: exampleMcpSpecs(),
  person: { email: "niko@example.com" },
  fallbackAgent: "stdio-test",
});
const ended = Promise.withResolvers();
server.server.onclose = () => ended.resolve();
const handle = serveStdio(() => server);
process.stdin.once("end", () => ended.resolve());
await ended.promise;
await idle();
await handle.close();
`;

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function overStdio(): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--input-type=module", "-e", CHILD],
    cwd: new URL("../..", import.meta.url).pathname,
    env: { PATH: process.env.PATH ?? "", MCP_URL: MCP.href, SPECS_URL: SPECS.href },
    stderr: "pipe",
  });
  const client = new Client({ name: "parity-test", version: "1" });
  closers.push(() => client.close());
  await client.connect(transport);
  return client;
}

/** A server per request, mounted as a host that serves HTTP mounts it. */
async function overHttp(): Promise<Client> {
  const handler = createMcpHandler(
    async () =>
      (
        await createMcpServer({
          ...EXAMPLE_MCP_SERVER,
          specs: exampleMcpSpecs(),
          person: { email: "niko@example.com" },
          fallbackAgent: "http-test",
        })
      ).server,
  );
  closers.push(() => handler.close());
  const transport = new StreamableHTTPClientTransport(new URL("http://mcp.invalid/mcp"), {
    fetch: (input, init) => handler.fetch(new Request(input, init)),
  });
  const client = new Client({ name: "parity-test", version: "1" });
  closers.push(() => client.close());
  await client.connect(transport);
  return client;
}

/** Everything a client can read from a server that doesn't depend on the transport. */
async function observe(client: Client) {
  const raw = (method: string, params: Record<string, unknown> = {}) =>
    client.request({ method, params }, ResultSchema);
  const skills = (await raw("skills/list")) as { skills?: { uri: string }[] };
  const call = await client.callTool({ name: "foo_show", arguments: { id: "x1" } });
  return {
    server: client.getServerVersion(),
    instructions: client.getInstructions(),
    capabilities: client.getServerCapabilities(),
    tools: await client.listTools(),
    prompts: await client.listPrompts(),
    resources: await client.listResources(),
    templates: await client.listResourceTemplates(),
    skills,
    skillFiles: await Promise.all(
      (skills.skills ?? []).map((s) => client.readResource({ uri: s.uri })),
    ),
    read: await client.readResource({ uri: "foo://item/x1" }),
    prompt: await client.getPrompt({ name: "foo_draft", arguments: { title: "T" } }),
    call: { content: call.content, structuredContent: call.structuredContent },
  };
}

it("serves one server of two specs the same over stdio and in createMcpHandler", async () => {
  const stdio = await observe(await overStdio());
  const http = await observe(await overHttp());
  expect(stdio.server).toEqual({ name: "ark", version: "7.8.9" });
  expect(stdio.tools.tools.map((t) => t.name)).toEqual(["foo_show", "bar_list"]);
  expect(stdio.prompts.prompts.map((p) => p.name)).toEqual(["foo_draft", "bar_plan"]);
  expect(stdio.resources.resources.map((r) => r.uri)).toEqual(["foo://index", "bar://index"]);
  expect(stdio.templates.resourceTemplates.map((t) => t.uriTemplate)).toEqual([
    "foo://item/{id}",
    "bar://thing/{id}",
  ]);
  // The SDK's catalog lists skills by name.
  expect(stdio.skills.skills?.map((s) => s.uri)).toEqual([
    "skill://bar/SKILL.md",
    "skill://foo/SKILL.md",
  ]);
  expect(stdio.instructions).toContain(EXAMPLE_MCP_SERVER.instructions);
  expect(stdio.instructions).toContain("foo (skill://foo/SKILL.md), bar (skill://bar/SKILL.md)");
  // One tool call's document and text, byte for byte.
  expect(JSON.stringify(http.call)).toBe(JSON.stringify(stdio.call));
  expect(JSON.stringify(http)).toBe(JSON.stringify(stdio));
});
