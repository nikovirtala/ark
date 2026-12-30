/**
 * Test-only: everything a client can read from `ark mcp`, in one document, so two servers (stdio and
 * HTTP, or two builds) are compared as text. Write results hold what a server makes up (event
 * names, times and commits); `settle` replaces those, and nothing else.
 */
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpError, ResultSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Fixture } from "./ark-fixture.js";
import { isError, structured, text } from "./ark-mcp.js";

/** `value` as JSON text with the made-up parts replaced, so equal servers give equal text. */
export function settle(value: unknown): string {
  return JSON.stringify(value)
    .replace(/\b[0-9a-f]{40}\b/g, "<commit>")
    .replace(/Committed [0-9a-f]{7}/g, "Committed <short>")
    .replace(/\b\d{8}T\d{6}Z-[a-z0-9]{4}\b/g, "<event>")
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/g, "<time>")
    .replace(/\b\d{4}-\d\d-\d\d\b/g, "<date>");
}

/**
 * A tool's answer, as the document and the text a client reads, or the JSON-RPC error that a call
 * of a tool the server doesn't list gets.
 */
export async function answer(client: Client, name: string, args: Record<string, unknown> = {}) {
  try {
    const r = await client.callTool({ name, arguments: args });
    return { isError: isError(r), document: structured(r), text: text(r) };
  } catch (e) {
    if (e instanceof McpError) return { rpcError: e.code, message: e.message };
    throw e;
  }
}

/** What a client reads that doesn't change: lists, resources, prompts, skills, read tools. */
export async function observeReads(client: Client, fx: Pick<Fixture, "decision" | "issue">) {
  const raw = (method: string) => client.request({ method, params: {} }, ResultSchema);
  const skills = (await raw("skills/list")) as { skills?: { uri: string }[] };
  const { decision: d, issue: i } = fx;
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
    resourceReads: await Promise.all(
      [
        "adr://index",
        `adr://decision/${d.base}`,
        "issues://index",
        "issues://ready",
        `issues://issue/${i.open}`,
      ].map((uri) => client.readResource({ uri })),
    ),
    promptGets: [
      await client.getPrompt({
        name: "adr_draft_from_discussion",
        arguments: { title: "Use Postgres" },
      }),
      await client.getPrompt({
        name: "issues_from_discussion",
        arguments: { title: "Login fails" },
      }),
      await client.getPrompt({ name: "issues_breakdown", arguments: { id: i.open } }),
    ],
    reads: [
      await answer(client, "adr_get", { id: d.base }),
      await answer(client, "adr_list", {}),
      await answer(client, "adr_search", { query: "Postgres" }),
      await answer(client, "adr_for_path", { path: "lib/a.ts" }),
      await answer(client, "adr_templates", {}),
      await answer(client, "issues_get", { id: i.open }),
      await answer(client, "issues_list", {}),
      await answer(client, "issues_ready", {}),
      await answer(client, "issues_search", { query: "Safari" }),
      await answer(client, "issues_for_path", { path: "lib/a.ts" }),
      await answer(client, "issues_templates", {}),
    ],
  };
}

/** Writes through one tool of each kind, and the refusals of tools the server doesn't list. */
export async function observeWrites(client: Client, fx: Pick<Fixture, "decision" | "issue">) {
  const { decision: d, issue: i } = fx;
  return {
    writes: [
      await answer(client, "adr_note", { id: d.base, text: "A note." }),
      await answer(client, "adr_scope", { id: d.pairA, set: ["lib/**"] }),
      await answer(client, "issues_comment", { id: i.open, text: "A comment." }),
      await answer(client, "issues_start", { id: i.other }),
      await answer(client, "issues_close", { id: i.other, reason: "Done when is met." }),
      await answer(client, "issues_close", { id: i.third }),
    ],
    refusals: [
      await answer(client, "adr_accept", { id: d.proposed }),
      await answer(client, "issues_reopen", { id: i.open }),
      await answer(client, "ark_show", { id: i.open }),
    ],
  };
}
