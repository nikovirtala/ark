import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { ConfigError, setupPieces, toolSetup } from "@nikovirtala/ledger";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { initDecisionLog } from "./init.js";
import { openDecisionLog } from "./log.js";
import { cliRepo } from "./test-support/cli.js";

/**
 * The setup `adr init --setup` writes outside ark (?74, R10): the version that runs, adr's own
 * pieces, no prepare script unless asked, no templates on a rerun. What is particular to ark comes
 * from `[setup]` in the config, which these tests set the way ark's own configs do.
 */
const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function repo(files: Record<string, string> = {}): Promise<TempRepo> {
  const r = await cliRepo(files);
  repos.push(r);
  return r;
}
const open = (r: TempRepo) => openDecisionLog({ cwd: r.root, gitOptions: { env: r.env } });
const read = (r: TempRepo, p: string) => readFile(join(r.root, p), "utf8");
const exists = (r: TempRepo, p: string) =>
  readFile(join(r.root, p)).then(
    () => true,
    () => false,
  );

/** `adr init --setup`, as the CLI runs it, for a tool running as `version`. */
async function init(
  r: TempRepo,
  o: { version?: string; prepare?: boolean; templates?: string[]; force?: string[] } = {},
) {
  const log = await open(r);
  const setup = await toolSetup(log, {
    tool: "adr",
    version: o.version ?? "9.9.9",
    harnesses: ["claude", "kiro"],
    ...(o.prepare === undefined ? {} : { prepare: o.prepare }),
    ...(o.force === undefined ? {} : { force: new Set(o.force) }),
  });
  return initDecisionLog(log, {
    commit: false,
    ...(o.templates === undefined ? {} : { templates: o.templates }),
    setup,
  });
}
const mcpArgs = async (r: TempRepo) =>
  (JSON.parse(await read(r, ".mcp.json")) as { mcpServers: Record<string, { args: string[] }> })
    .mcpServers;

describe("the generic setup", () => {
  it("pins the version that is running, and only adr", async () => {
    const r = await repo();
    await init(r, { version: "3.4.5" });
    const servers = await mcpArgs(r);
    expect(Object.keys(servers)).toEqual(["adr"]);
    expect(servers.adr?.args).toEqual(["-y", "@nikovirtala/adr@3.4.5", "mcp"]);
    expect(await read(r, ".claude/hooks/session-start.sh")).toContain(
      "--package=@nikovirtala/adr@3.4.5",
    );
  });

  it("takes the pin from [setup.pins] in the config when it names one", async () => {
    const r = await repo({
      "docs/adr/adr.toml": '[setup.pins]\nadr = "1.2.3"\n',
    });
    await init(r, { version: "3.4.5" });
    expect((await mcpArgs(r)).adr?.args).toEqual(["-y", "@nikovirtala/adr@1.2.3", "mcp"]);
    expect(await read(r, ".kiro/settings/mcp.json")).toContain("@nikovirtala/adr@1.2.3");
  });

  it("refuses a pin that is not an exact version, naming the key", async () => {
    const r = await repo({ "docs/adr/adr.toml": '[setup.pins]\nadr = "^1.0.0"\n' });
    await expect(init(r)).rejects.toThrow(ConfigError);
    await expect(init(r)).rejects.toThrow(/setup\.pins\.adr must be an exact version/);
  });

  it("writes no prepare script by default, and no package.json for one", async () => {
    const r = await repo({ "package.json": '{"name":"x","scripts":{"build":"b"}}\n' });
    await init(r);
    expect(JSON.parse(await read(r, "package.json"))).toEqual({
      name: "x",
      scripts: { build: "b" },
    });
    const none = await repo();
    await init(none);
    expect(await exists(none, "package.json")).toBe(false);
  });

  it("writes the install-time hook installer with prepare, in front of the scripts", async () => {
    const r = await repo({ "package.json": '{"name":"x","scripts":{"build":"b"}}\n' });
    await init(r, { prepare: true, version: "3.4.5" });
    const pkg = JSON.parse(await read(r, "package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts.prepare).toBe("npx -y @nikovirtala/adr@3.4.5 hooks install || true");
    expect(Object.keys(pkg.scripts)).toEqual(["prepare", "build"]);
  });

  it("writes the prepare script a config names without being asked", async () => {
    const r = await repo({
      "package.json": '{"name":"x"}\n',
      "docs/adr/adr.toml": '[setup]\nprepare = "node scripts/hooks.mjs"\n',
    });
    await init(r);
    expect((JSON.parse(await read(r, "package.json")) as { scripts: object }).scripts).toEqual({
      prepare: "node scripts/hooks.mjs",
    });
  });

  it("keeps an existing prepare script and says so", async () => {
    const r = await repo({ "package.json": '{"name":"x","scripts":{"prepare":"mine"}}\n' });
    const doc = await init(r, { prepare: true });
    expect(await read(r, "package.json")).toBe('{"name":"x","scripts":{"prepare":"mine"}}\n');
    expect(doc.notes).toContain(
      "package.json already has a scripts.prepare, so it is left as it is; run adr init --force prepare to replace it",
    );
    // Only --force replaces it.
    await init(r, { prepare: true, force: ["prepare"] });
    expect(await read(r, "package.json")).toContain("hooks install");
  });

  it("runs no tool the repository doesn't use, and none whose setup hasn't pinned it", async () => {
    const r = await repo();
    await init(r);
    for (const f of [
      ".claude/hooks/session-start.sh",
      ".claude/hooks/before-edit.sh",
      ".kiro/hooks/session-start.sh",
      ".kiro/hooks/before-edit.sh",
    ]) {
      expect(await read(r, f), f).not.toMatch(/issues/i);
    }
    // A sibling with a config but no setup of its own is protected, and its commands are not run.
    const s = await repo({ "docs/issues/issues.toml": "[log]\n" });
    await init(s);
    const script = await read(s, ".claude/hooks/session-start.sh");
    expect(script).not.toContain("issues list");
    expect(script).not.toContain("issues ready");
    expect(script).not.toContain("@nikovirtala/issues");
    expect(await read(s, ".claude/settings.json")).toContain("Edit(/docs/issues/events/**)");
    // Once that sibling's own setup pinned it, the shared hooks run it too, at its version.
    await s.write(
      ".mcp.json",
      `${JSON.stringify({ mcpServers: { issues: { command: "npx", args: ["-y", "@nikovirtala/issues@2.0.0", "mcp"] } } })}\n`,
    );
    await init(s);
    expect(await read(s, ".claude/hooks/session-start.sh")).toContain(
      "--package=@nikovirtala/issues@2.0.0",
    );
    expect(await read(s, ".claude/hooks/session-start.sh")).toContain("issues ready");
  });

  it("writes no template on a rerun, so a removed one stays removed", async () => {
    const r = await repo();
    await init(r);
    expect(await exists(r, "docs/adr/templates/nygard.md")).toBe(true);
    await rm(join(r.root, "docs/adr/templates/nygard.md"));
    await init(r);
    expect(await exists(r, "docs/adr/templates/nygard.md")).toBe(false);
  });

  it("changes nothing on a second run (R3)", async () => {
    const r = await repo({ "package.json": '{"name":"x"}\n' });
    await init(r, { prepare: true });
    const files = [
      ".mcp.json",
      "package.json",
      "ark-setup.lock",
      ".claude/settings.json",
      ".claude/hooks/session-start.sh",
      ".kiro/hooks/protect-logs.sh",
    ];
    const before = await Promise.all(files.map((f) => read(r, f)));
    const doc = await init(r, { prepare: true });
    expect(doc.written).toEqual([]);
    expect(await Promise.all(files.map((f) => read(r, f)))).toEqual(before);
  });

  it("names nothing of ark's records unless the config's note does", async () => {
    const plain = await repo();
    await init(plain);
    const noted = await repo({ "docs/adr/adr.toml": '[setup]\nnote = "Because of ADR-0017."\n' });
    await init(noted);
    expect(await read(plain, ".claude/hooks/session-start.sh")).not.toMatch(/ADR-0017|03-setup/);
    const script = await read(noted, ".claude/hooks/session-start.sh");
    expect(script).toContain("# Because of ADR-0017.");
  });

  it("builds the same pieces per tool and harness as doctor checks", async () => {
    const r = await repo();
    const setup = await toolSetup(await open(r), {
      tool: "adr",
      version: "1.0.0",
      harnesses: ["kiro"],
    });
    const ids = setupPieces(setup).map((p) => p.id);
    expect(ids).toContain("kiro.mcp.adr");
    expect(ids.some((id) => id.startsWith("claude."))).toBe(false);
    expect(ids).not.toContain("prepare");
  });
});
