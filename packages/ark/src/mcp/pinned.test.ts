import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { isPinned } from "./pinned.js";

// ARK-43: an exact pin is a choice, so the note says which version is newer and not that something
// is wrong. A repository pins in `[setup.pins]` of a tool's config or in an MCP entry.

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

async function pinned(files: Record<string, string>): Promise<boolean> {
  const repo = await createTempRepo({ files: { "README.md": "x\n", ...files } });
  repos.push(repo);
  return isPinned(repo.root, { env: repo.env });
}

const pins = (body: string) => `[policy]\nauto_commit = true\n\n[setup.pins]\n${body}\n`;
const entry = (spec: string) =>
  JSON.stringify({ mcpServers: { ark: { command: "npx", args: ["-y", spec, "mcp"] } } });

describe("a repository that pins", () => {
  it.each([
    ["ark in adr.toml", "docs/adr/adr.toml", pins('ark = "0.1.0"')],
    ["adr in adr.toml", "docs/adr/adr.toml", pins('adr = "0.12.0"')],
    ["issues in issues.toml", "docs/issues/issues.toml", pins('issues = "0.12.0"')],
    ["ark in a config at the root", "issues.toml", pins('ark = "0.1.0-next.1"')],
    ["adr in a config at the root", "adr.toml", pins('adr = "0.12.0"')],
  ])("is pinned by %s", async (_what, path, text) => {
    expect(await pinned({ [path]: text })).toBe(true);
  });

  it.each(["@nikovirtala/ark@0.1.0", "@nikovirtala/ark@0.1.0-next.3", "@nikovirtala/ark@12.34.56"])(
    "is pinned by an MCP entry that runs %s",
    async (spec) => {
      expect(await pinned({ ".mcp.json": entry(spec) })).toBe(true);
      expect(await pinned({ ".kiro/settings/mcp.json": entry(spec) })).toBe(true);
    },
  );
});

describe("a repository that doesn't", () => {
  it("has no config", async () => {
    expect(await pinned({})).toBe(false);
  });

  it("has configs without pins", async () => {
    expect(
      await pinned({
        "docs/adr/adr.toml": "[policy]\nauto_commit = true\n",
        "docs/issues/issues.toml": '[setup]\nnote = "x"\n',
      }),
    ).toBe(false);
  });

  it("pins a tool that isn't one of ours", async () => {
    expect(await pinned({ "docs/adr/adr.toml": pins('ledger = "0.1.0"') })).toBe(false);
  });

  it.each([
    "@nikovirtala/ark@latest",
    "@nikovirtala/ark@next",
    "@nikovirtala/ark@^0.1.0",
    "@nikovirtala/ark@0.1",
    "@nikovirtala/ark",
    "@nikovirtala/adr@0.12.0",
    "@nikovirtala/ark-other@0.1.0",
  ])("follows a channel with %s", async (spec) => {
    expect(await pinned({ ".mcp.json": entry(spec) })).toBe(false);
  });

  it("has an MCP entry that isn't JSON, or a config that doesn't parse", async () => {
    expect(await pinned({ ".mcp.json": "{" })).toBe(false);
    expect(await pinned({ "docs/adr/adr.toml": "[setup.pins\n" })).toBe(false);
    expect(await pinned({ "docs/adr/adr.toml": pins('ark = "latest"') })).toBe(false);
  });

  it("isn't a repository", async () => {
    expect(await isPinned("/nonexistent-ark-folder")).toBe(false);
  });
});
