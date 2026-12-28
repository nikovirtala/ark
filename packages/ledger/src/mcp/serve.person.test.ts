import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { ConfigError } from "../errors.js";
import { serveMcp } from "./serve.js";
import type { McpTool } from "./types.js";

// The text a harness leaves in the variable when it doesn't expand it.
const PLACEHOLDER = `$${"{"}ARK_ON_BEHALF_OF}`;
const PLACEHOLDER_DEFAULT = `$${"{"}ARK_ON_BEHALF_OF:-}`;

const who: McpTool = {
  name: "t_who",
  description: "Returns the connection's person and fallback agent.",
  inputSchema: { type: "object", additionalProperties: false },
  run: async (_, ctx) => ({
    document: { person: ctx.person, fallbackAgent: ctx.fallbackAgent },
    headers: [],
    text: "",
  }),
};

async function whoIs(env: NodeJS.ProcessEnv): Promise<unknown> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const served = serveMcp(
    { name: "t", version: "1", tools: [who] },
    { transport: serverSide, env, stderr: { write: () => {} } },
  );
  const client = new Client({ name: "c", version: "1" });
  await client.connect(clientSide);
  const r = await client.callTool({ name: "t_who", arguments: {} });
  await client.close();
  await served;
  return r.structuredContent;
}

it.each<[string, NodeJS.ProcessEnv, unknown]>([
  ["unset", {}, { email: null, why: "unset" }],
  ["empty", { ARK_ON_BEHALF_OF: "" }, { email: null, why: "unset" }],
  ["blank", { ARK_ON_BEHALF_OF: "  " }, { email: null, why: "unset" }],
  [
    "an unexpanded placeholder",
    { ARK_ON_BEHALF_OF: PLACEHOLDER },
    { email: null, why: "unexpanded-placeholder" },
  ],
  [
    "a placeholder with a default",
    { ARK_ON_BEHALF_OF: PLACEHOLDER_DEFAULT },
    { email: null, why: "unexpanded-placeholder" },
  ],
  ["an address, trimmed", { ARK_ON_BEHALF_OF: " ann@example.com " }, { email: "ann@example.com" }],
])("serveMcp maps ARK_ON_BEHALF_OF %s to the person the factory takes", async (_, env, person) => {
  expect(await whoIs({ ...env, ARK_AGENT: " kiro " })).toEqual({
    person,
    fallbackAgent: "kiro",
  });
});

it("serveMcp refuses an ARK_ON_BEHALF_OF that isn't an address, before serving", async () => {
  const [, serverSide] = InMemoryTransport.createLinkedPair();
  await expect(
    serveMcp(
      { name: "t", version: "1", tools: [who] },
      { transport: serverSide, env: { ARK_ON_BEHALF_OF: "niko" }, stderr: { write: () => {} } },
    ),
  ).rejects.toBeInstanceOf(ConfigError);
});
