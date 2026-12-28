// Imports only types, so Node can run this file as it is (type stripping): a test starts a child
// process that serves these specs over stdio, and compares it with the same specs over HTTP.
import type { McpKindSpec } from "./types.js";

const skillText = (name: string, tool: string) => `---
name: ${name}
description: Use when working with ${name} records.
---

# ${name}

Call ${tool}.
`;

/**
 * Two read-only specs of different kinds, `foo` and `bar`, for tests of a server built from
 * several: each has a tool, a tool it doesn't list, a prompt, a resource, a resource template and
 * a skill, and answers the same text every time.
 */
export function exampleMcpSpecs(): readonly McpKindSpec[] {
  const foo: McpKindSpec = {
    name: "foo",
    tools: [
      {
        name: "foo_show",
        title: "Show a foo",
        description: "Shows one foo.",
        inputSchema: {
          type: "object",
          properties: { id: { type: "string", minLength: 1 } },
          required: ["id"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
        run: async (input) => ({
          document: { format: "foo-show/v1", id: String(input.id), items: [1, 2, 3] },
          headers: [{ line: `FOO-1 (${String(input.id)}) · accepted`, warning: null }],
          text: `a foo called ${String(input.id)}`,
        }),
      },
    ],
    unavailable: { foo_drop: "foo_drop is switched off in this repository" },
    prompts: [
      {
        name: "foo_draft",
        description: "Drafts a foo.",
        arguments: [{ name: "title", description: "The title", required: true }],
        get: async (args) => `Draft a foo called ${args.title}.`,
      },
    ],
    resources: [
      {
        uri: "foo://index",
        name: "foo-index",
        description: "All foos.",
        mimeType: "text/markdown",
        read: async () => ({ header: null, text: "# Foos\n" }),
      },
    ],
    resourceTemplates: [
      {
        uriTemplate: "foo://item/{id}",
        name: "foo-item",
        description: "One foo.",
        mimeType: "text/markdown",
        read: async ({ id }) => ({
          header: { line: `FOO-1 (${id}) · accepted`, warning: null },
          text: `foo ${id}\n`,
        }),
      },
    ],
    skills: [{ name: "foo", text: skillText("foo", "foo_show") }],
  };
  const bar: McpKindSpec = {
    name: "bar",
    tools: [
      {
        name: "bar_list",
        description: "Lists bars.",
        inputSchema: { type: "object", additionalProperties: false },
        annotations: { readOnlyHint: true },
        run: async () => ({
          document: { format: "bar-list/v1", bars: ["a", "b"] },
          headers: [],
          text: "bars a, b",
        }),
      },
    ],
    prompts: [
      {
        name: "bar_plan",
        description: "Plans bars.",
        arguments: [],
        get: async () => "Plan the bars.",
      },
    ],
    resources: [
      {
        uri: "bar://index",
        name: "bar-index",
        description: "All bars.",
        mimeType: "text/markdown",
        read: async () => ({ header: null, text: "# Bars\n" }),
      },
    ],
    resourceTemplates: [
      {
        uriTemplate: "bar://thing/{id}",
        name: "bar-thing",
        description: "One bar.",
        mimeType: "text/markdown",
        read: async ({ id }) => ({ header: null, text: `bar ${id}\n` }),
      },
    ],
    skills: [{ name: "bar", text: skillText("bar", "bar_list") }],
  };
  return [foo, bar];
}

/** What the server of {@link exampleMcpSpecs} says about itself. */
export const EXAMPLE_MCP_SERVER = {
  name: "ark",
  version: "7.8.9",
  instructions: "Read foo and bar records with foo_show and bar_list.",
} as const;
