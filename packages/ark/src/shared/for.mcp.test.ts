import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connect,
  isError,
  runArkCli,
  structured,
  text,
  toolNames,
} from "../test-support/ark-mcp.js";
import { type ForFixture, forRepo } from "../test-support/for-fixture.js";
import { type MountedTool, mountSharedTool } from "../test-support/shared-tool.js";

// `ark_for` mounted in a server of ledger's, as ?148 will mount it in `ark mcp`: the tool is
// built, and the document it returns is the one `ark for --json` prints (ADR-0012).

let f: ForFixture;
let tool: MountedTool;
beforeAll(async () => {
  f = await forRepo();
  tool = await mountSharedTool(f.repo, "for");
}, 120_000);
afterAll(async () => {
  await tool?.close();
  await f?.repo.dispose();
});

/** What `ark for … --json` prints, exactly. */
const cliJson = (...args: string[]) => {
  const r = runArkCli(f.repo, ["for", ...args, "--json"]);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
};
/** The document of a result as the CLI prints it: indented, with a newline. */
const printed = (r: unknown) => `${JSON.stringify(structured(r), null, 2)}\n`;

describe("ark_for", { timeout: 60_000 }, () => {
  it("is the one tool of the server, read-only, with the inputs of the design", async () => {
    expect(await toolNames(tool.client)).toEqual(["ark_for"]);
    const t = (await tool.client.listTools()).tools[0];
    expect(t?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(t?.inputSchema).toMatchObject({
      type: "object",
      required: ["paths"],
      additionalProperties: false,
    });
    expect(Object.keys(t?.inputSchema.properties ?? {})).toEqual([
      "paths",
      "kind",
      "include_inactive",
    ]);
  });

  it.each([
    [{ paths: ["src/a.ts"] }, ["src/a.ts"]],
    [{ paths: ["src/b.ts", "README.md", "src/d.ts"] }, ["src/b.ts", "README.md", "src/d.ts"]],
    [{ paths: ["src/c.ts"], include_inactive: true }, ["src/c.ts", "--all"]],
    [{ paths: ["src/c.ts"], include_inactive: false }, ["src/c.ts"]],
    [{ paths: ["src/a.ts"], kind: "issues" }, ["src/a.ts", "--kind", "issues"]],
    [
      { paths: ["src/a.ts", "src/b.ts", "src/a.ts", "nope"] },
      ["src/a.ts", "src/b.ts", "src/a.ts", "nope"],
    ],
    [{ paths: ["src/a.ts", "src/a.ts"] }, ["src/a.ts", "src/a.ts"]],
    [{ paths: ["./src/a.ts", "src/a.ts"] }, ["./src/a.ts", "src/a.ts"]],
  ])("returns the document `ark for --json` prints, byte for byte: %j", async (input, args) => {
    const r = await tool.call(input);
    expect(isError(r)).toBe(false);
    expect(printed(r)).toBe(cliJson(...args));
  });

  it("leads its text with the state headers of the records that carry a warning", async () => {
    const r = await tool.call({ paths: ["src/a.ts", "src/b.ts"] });
    const out = text(r);
    expect(
      out.startsWith(`ADR-0002 (${f.decision.old}) · superseded\nSUPERSEDED by ADR-0003`),
    ).toBe(true);
    expect(out).toContain(`\n?2 (${f.issue.blocked}) · open\nBLOCKED by ?1`);
    // The text after the headers is the CLI's text.
    expect(out.endsWith(runArkCli(f.repo, ["for", "src/a.ts", "src/b.ts"]).stdout)).toBe(true);
    const clean = text(await tool.call({ paths: ["README.md"] }));
    expect(clean).toBe("README.md\n  no records\n");
  });

  it.each([
    [{}, /paths/],
    [{ paths: [] }, /paths/],
    [{ paths: [""] }, /paths/],
    [{ paths: Array.from({ length: 101 }, (_, i) => `src/${i}.ts`) }, /paths/],
    [{ paths: ["src/a.ts"], bogus: 1 }, /bogus|additional/i],
    [{ paths: ["src/a.ts"], include_inactive: "yes" }, /include_inactive/],
  ])("refuses the input %j", async (input, message) => {
    const r = await tool.call(input).catch((e: unknown) => e);
    const msg = r instanceof Error ? r.message : text(r);
    expect(r instanceof Error || isError(r)).toBe(true);
    expect(msg).toMatch(message);
  });

  it.each([
    [{ paths: ["src"] }, /src is a directory/],
    [{ paths: ["../outside.ts"] }, /outside the repository/],
    [
      { paths: ["src/a.ts"], kind: "plan" },
      /unknown kind plan; this repository has adr and issues/,
    ],
  ])("refuses %j as a usage error", async (input, message) => {
    const r = await tool.call(input);
    expect(isError(r)).toBe(true);
    expect(text(r)).toMatch(message);
  });
});

describe("ark mcp", { timeout: 60_000 }, () => {
  it("doesn't list ark_for or ark_templates until ?148 lists the shared tools", async () => {
    const c = await connect(f.repo);
    try {
      const names = await toolNames(c.client);
      expect(names).not.toContain("ark_for");
      expect(names).not.toContain("ark_templates");
      expect(names).toContain("adr_for_path");
      expect(names).toContain("issues_for_path");
    } finally {
      await c.close();
    }
  });
});
