import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { createMcpServer } from "./create.js";
import { createMcpHandler, fallbackAgentFromEnv, personFromEnv, serveMcpHandle } from "./index.js";
import type { McpKindSpec } from "./types.js";

const spec = (name: string): McpKindSpec => ({
  name,
  tools: [
    {
      name: `${name}_who`,
      description: "Returns the connection's person and fallback agent.",
      inputSchema: { type: "object", additionalProperties: false },
      run: async (_, ctx) => ({
        document: { person: ctx.person, fallbackAgent: ctx.fallbackAgent },
        headers: [],
        text: "",
      }),
    },
  ],
});

it("serveMcpHandle serves a handle of two specs over the given transport, until the client goes", async () => {
  const handle = await createMcpServer({
    name: "ark",
    version: "1",
    specs: [spec("foo"), spec("bar")],
    person: { email: "ann@example.com" },
    fallbackAgent: "kiro",
    warnings: { write: () => {} },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const served = serveMcpHandle(handle, {
    name: "ark",
    stderr: { write: () => {} },
    transport: serverSide,
  });
  const client = new Client({ name: "c", version: "1" });
  await client.connect(clientSide);
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["foo_who", "bar_who"]);
  const r = await client.callTool({ name: "bar_who", arguments: {} });
  expect(r.structuredContent).toEqual({
    person: { email: "ann@example.com" },
    fallbackAgent: "kiro",
  });
  await client.close();
  await served;
});

it("exports the env readers that serveMcp uses, and the SDK's HTTP handler", () => {
  expect(personFromEnv({ ARK_ON_BEHALF_OF: " a@b.co " })).toEqual({ email: "a@b.co" });
  expect(personFromEnv({})).toEqual({ email: null, why: "unset" });
  expect(fallbackAgentFromEnv({ ARK_AGENT: " kiro " })).toBe("kiro");
  expect(fallbackAgentFromEnv({ ARK_AGENT: " " })).toBeNull();
  expect(typeof createMcpHandler).toBe("function");
});
