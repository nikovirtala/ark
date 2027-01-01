import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SHARED_VERB_NAMES,
  SHARED_VERBS,
  type SharedVerb,
  sharedCliCommands,
  sharedMcpTools,
} from "./index.js";

const DIR = dirname(fileURLToPath(import.meta.url));
const FILE_OF: Record<string, string> = {
  show: "show.ts",
  list: "list.ts",
  search: "search.ts",
  for: "for.ts",
  templates: "templates.ts",
  link: "link.ts",
  unlink: "unlink.ts",
};

describe("the table of shared verbs", () => {
  it("has the seven verbs of the design, once each, in the order of their names", () => {
    expect(SHARED_VERB_NAMES).toEqual([
      "show",
      "list",
      "search",
      "for",
      "templates",
      "link",
      "unlink",
    ]);
    expect(SHARED_VERBS.map((v) => v.name)).toEqual([...SHARED_VERB_NAMES]);
  });

  it.each(SHARED_VERB_NAMES)(
    "keeps %s in a file of its own, which exports that entry alone",
    async (name) => {
      const file = FILE_OF[name] ?? "";
      expect(existsSync(join(DIR, file)), file).toBe(true);
      const entries = Object.values(
        await import(`./${file.replace(/\.ts$/, ".js")}`),
      ) as SharedVerb[];
      expect(entries.map((e) => e.name)).toEqual([name]);
      expect(SHARED_VERBS).toContain(entries[0]);
    },
  );

  it("names each verb's command after it, and its tool `ark_<name>`", () => {
    for (const v of SHARED_VERBS) {
      expect(v.cli.name).toBe(v.name);
      expect(v.cli.summary).not.toBe("");
      expect(v.mcp.name).toBe(`ark_${v.name}`);
    }
  });

  it("shows `show`, `list`, `for`, `templates`, `link` and `unlink` on the CLI and no verb over MCP until ?148 lists the tools", () => {
    const built = ["show", "list", "for", "templates", "link", "unlink"];
    expect(SHARED_VERBS.filter((v) => v.cli.visible).map((v) => v.name)).toEqual(built);
    expect(SHARED_VERBS.filter((v) => v.mcp.visible)).toEqual([]);
    expect(sharedCliCommands().map((c) => c.name)).toEqual(built);
    expect(sharedMcpTools({ cwd: "/nowhere", env: {}, version: "0.0.0" })).toEqual([]);
    expect(sharedMcpTools({ cwd: "/nowhere", env: {}, version: "0.0.0" }, [])).toEqual([]);
  });

  it("builds ark_show, though the server doesn't list it yet", () => {
    const show = SHARED_VERBS[0] as SharedVerb;
    const tool = show.mcp.build({ cwd: "/", env: {}, version: "0.0.0" });
    expect(tool.name).toBe("ark_show");
    expect(tool.inputSchema).toMatchObject({
      required: ["id"],
      additionalProperties: false,
      properties: {
        id: { type: "string" },
        kind: { type: "string" },
        ref: { type: "string" },
        include_history: { type: "boolean" },
        include_comments: { type: "boolean" },
      },
    });
    expect(Object.keys((tool.inputSchema as { properties: object }).properties)).toEqual([
      "id",
      "kind",
      "ref",
      "include_history",
      "include_comments",
    ]);
    expect(tool.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
  });

  it("builds ark_list, though the server doesn't list it yet", () => {
    const list = SHARED_VERBS.find((v) => v.name === "list") as SharedVerb;
    expect(list.mcp.visible).toBe(false);
    const tool = list.mcp.build({ cwd: "/", env: {}, version: "0.0.0" });
    expect(tool.name).toBe("ark_list");
    // The inputs of the design, with the filters that the kinds declare between include_inactive and limit.
    expect(Object.keys((tool.inputSchema as { properties: object }).properties)).toEqual([
      "kind",
      "state",
      "include_inactive",
      "label",
      "assignee",
      "limit",
      "source",
    ]);
    expect(tool.inputSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      properties: {
        kind: { type: "string" },
        state: { type: "array", minItems: 1, items: { type: "string" } },
        include_inactive: { type: "boolean" },
        label: { type: "array", items: { type: "string" } },
        assignee: { type: "array", items: { type: "string" } },
        limit: { type: "integer", minimum: 1, maximum: 1000 },
        source: { type: "string" },
      },
    });
    expect(tool.inputSchema).not.toHaveProperty("required");
    expect(tool.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
  });

  it("builds ark_for and ark_templates, though the server doesn't list them yet", () => {
    const built = (name: string) =>
      (SHARED_VERBS.find((v) => v.name === name) as SharedVerb).mcp.build({
        cwd: "/",
        env: {},
        version: "0.0.0",
      });
    const forTool = built("for");
    expect(forTool.name).toBe("ark_for");
    expect(forTool.inputSchema).toMatchObject({
      required: ["paths"],
      additionalProperties: false,
      properties: {
        paths: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: { type: "string", minLength: 1, maxLength: 4096 },
        },
        kind: { type: "string" },
        include_inactive: { type: "boolean" },
      },
    });
    expect(Object.keys((forTool.inputSchema as { properties: object }).properties)).toEqual([
      "paths",
      "kind",
      "include_inactive",
    ]);
    expect(forTool.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
    const templatesTool = built("templates");
    expect(templatesTool.name).toBe("ark_templates");
    expect(templatesTool.inputSchema).toMatchObject({
      additionalProperties: false,
      properties: { kind: { type: "string" } },
    });
    expect(Object.keys((templatesTool.inputSchema as { properties: object }).properties)).toEqual([
      "kind",
    ]);
    expect(templatesTool.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
  });

  it.each(
    SHARED_VERBS.filter(
      (v) => !["show", "list", "for", "templates", "link", "unlink"].includes(v.name),
    ),
  )("refuses to run or build the verb $name, which isn't built", async (verb) => {
    await expect(verb.cli.run({} as never, "0.0.0", [])).rejects.toThrow(
      `ark ${verb.name}: the command isn't built yet`,
    );
    expect(() => verb.mcp.build({ cwd: "/", env: {}, version: "0.0.0" })).toThrow(
      `ark ${verb.name}: the tool isn't built yet`,
    );
  });
});

describe("the files of the shared verbs", () => {
  // Reading the table loads no code of a kind, of git or of MCP, so `ark --version` and a kind's
  // own command stay as light as before: a verb imports what it needs when it runs.
  const IMPORT = /^\s*(import|export)\b[^;]*?\bfrom\s+(["'])([^"']+)\2/gm;

  it.each(
    Object.values(FILE_OF).concat([
      "index.ts",
      "linking.ts",
      "linking-verb.ts",
      "not-built.ts",
      "record.ts",
      "types.ts",
    ]),
  )("%s imports only types of other packages, and files of shared/", (file) => {
    const text = readFileSync(join(DIR, file), "utf8");
    const bad = [...text.matchAll(IMPORT)]
      .filter((m) => !m[0].trimStart().match(/^(import|export) type\b/) && !m[3]?.startsWith("./"))
      .map((m) => m[3]);
    expect(bad).toEqual([]);
  });

  it.each([...Object.values(FILE_OF), "linking.ts", "linking-verb.ts", "record.ts"])(
    "%s doesn't import a kind",
    (file) => {
      const text = readFileSync(join(DIR, file), "utf8");
      expect(text).not.toMatch(/kinds\//);
    },
  );
});
