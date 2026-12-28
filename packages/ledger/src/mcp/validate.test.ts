import { describe, expect, it } from "vitest";
import { createMcpServer } from "./create.js";
import type { McpKindSpec } from "./types.js";
import { compileInputSchema, heldInputSchemas } from "./validate.js";

/** A spec as adr's and issues' tool functions make it: new schema objects on every call. */
function spec(kind: string, tools: number): McpKindSpec {
  return {
    name: kind,
    tools: Array.from({ length: tools }, (_, i) => ({
      name: `${kind}_tool${String.fromCharCode(97 + i)}`,
      description: "d",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string", minLength: 1 }, n: { type: "integer", maximum: i } },
        required: ["text"],
        additionalProperties: false,
      },
      run: async () => ({ document: {}, headers: [], text: "" }),
    })),
  };
}

const build = (specs: readonly McpKindSpec[]) =>
  createMcpServer({
    name: "ark",
    version: "1",
    specs,
    person: { email: null, why: "unset" },
    fallbackAgent: null,
  });

describe("input schemas held by the server factory", () => {
  it("holds nothing more after many builds from fresh but equal schema objects", async () => {
    await build([spec("held", 8)]);
    const afterFirst = heldInputSchemas();
    expect(afterFirst.cached).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < 300; i++) await build([spec("held", 8)]);
    expect(heldInputSchemas()).toEqual(afterFirst);
  });

  it("gives equal schemas the same validator, which still validates each input", () => {
    const schema = () => ({
      type: "object",
      properties: { a: { type: "string" } },
      required: ["a"],
      additionalProperties: false,
    });
    const one = compileInputSchema("t_a", schema());
    const two = compileInputSchema("t_b", schema());
    expect(two).toBe(one);
    expect(one({ a: "x" })).toBe(true);
    expect(one({})).toBe(false);
    expect(one.errors?.[0]?.message).toContain("required");
  });

  it("validates by the schema's text when the caller changes the object it compiled", () => {
    const schema: Record<string, unknown> = {
      type: "object",
      properties: { a: { type: "string" } },
      additionalProperties: false,
    };
    const first = compileInputSchema("t_a", schema as never);
    expect(first({})).toBe(true);
    // The object changes after it was compiled: ajv caches by identity, so compiling the same
    // object again must not hand back the validator of its old text.
    schema.required = ["a"];
    const changed = compileInputSchema("t_a", schema as never);
    expect(changed({})).toBe(false);
    expect(changed({ a: "x" })).toBe(true);
    // A fresh schema equal to the changed one gets a validator of that text, not the old one.
    const fresh = compileInputSchema("t_b", {
      type: "object",
      properties: { a: { type: "string" } },
      additionalProperties: false,
      required: ["a"],
    });
    expect(fresh({})).toBe(false);
    expect(fresh({ a: "x" })).toBe(true);
    // And the old text still validates as it did.
    const again = compileInputSchema("t_c", {
      type: "object",
      properties: { a: { type: "string" } },
      additionalProperties: false,
    });
    expect(again({})).toBe(true);
  });

  it("doesn't keep a schema that failed to compile", () => {
    const bad = { type: "object", properties: { a: { type: "nope" } } };
    expect(() => compileInputSchema("t_a", bad)).toThrow("doesn't compile");
    expect(() => compileInputSchema("t_a", bad)).toThrow("doesn't compile");
  });
});
