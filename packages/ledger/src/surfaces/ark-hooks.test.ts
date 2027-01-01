import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HookConflictError } from "../errors.js";
import { installHooks } from "../hooks/install.js";
import { installMergeDriver } from "../hooks/merge-driver.js";
import { exampleMachineKind as kind } from "../testing/example-machine-kind.js";
import { legacyInstallHooks } from "../testing/legacy-hooks-0-12.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import {
  ARK_PACKAGE,
  type ArkHooksLog,
  arkHookCommands,
  arkPin,
  installArkHooks,
  printArkHooks,
  uninstallArkHooks,
} from "./ark-hooks.js";
import { openToolLog } from "./tool-log.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function repo(files: Record<string, string> = {}): Promise<TempRepo> {
  const r = await createTempRepo({ files: { "README.md": "x\n", ...files } });
  repos.push(r);
  return r;
}
const logOf = async (r: TempRepo, name = "widget"): Promise<ArkHooksLog> => ({
  name,
  log: await openToolLog({ cwd: r.root, tool: "widget", kind, gitOptions: { env: r.env } }),
});
const config = (r: TempRepo, key: string) => {
  try {
    return execFileSync("git", ["config", "--local", key], {
      cwd: r.root,
      env: { ...process.env, ...r.env },
      encoding: "utf8",
    }).trim();
  } catch {
    return null;
  }
};
const COMMITTED = '[log]\nindex = "committed"\n';
const SHIMS = ["pre-commit", "commit-msg", "pre-push", "post-merge"];

describe("arkHookCommands", () => {
  it("is the four commands of ark, with no root prefix", () => {
    expect(arkHookCommands()).toEqual({
      "pre-commit": ["hooks", "run", "pre-commit"],
      "commit-msg": ["hooks", "trailers", "{args}"],
      "pre-push": ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
      "post-merge": ["list", "--since", "ORIG_HEAD"],
    });
  });
});

describe("arkPin", () => {
  it("takes [setup.pins] ark, then the ark entry of an MCP config, then the running version if exact", async () => {
    const mcp = (v: string) =>
      JSON.stringify({ mcpServers: { ark: { args: ["-y", `${ARK_PACKAGE}@${v}`, "mcp"] } } });
    const pinned = await logOf(
      await repo({ "widget.toml": '[setup.pins]\nark = "1.0.0"\n', ".mcp.json": mcp("2.0.0") }),
    );
    expect(await arkPin([pinned], "3.0.0")).toBe("1.0.0");
    const viaMcp = await logOf(await repo({ ".mcp.json": mcp("2.0.0") }));
    expect(await arkPin([viaMcp], "3.0.0")).toBe("2.0.0");
    const viaKiro = await logOf(await repo({ ".kiro/settings/mcp.json": mcp("2.1.0") }));
    expect(await arkPin([viaKiro], "3.0.0")).toBe("2.1.0");
    const plain = await logOf(await repo());
    expect(await arkPin([plain], "3.0.0")).toBe("3.0.0");
    expect(await arkPin([plain], "latest")).toBeNull();
    // A range in the MCP config pins nothing.
    const range = await logOf(await repo({ ".mcp.json": mcp("latest") }));
    expect(await arkPin([range], "3.0.0")).toBe("3.0.0");
  });
});

describe("installArkHooks", () => {
  it("registers ark in the four shims, writes the driver ark runs, and a second install changes nothing", async () => {
    const r = await repo({ "widget.toml": COMMITTED });
    const l = await logOf(r);
    const first = await installArkHooks(r.git, [l], { running: "1.2.3", replace: ["widget"] });
    expect(first).toMatchObject({
      format: "ark-hooks/v1",
      action: "install",
      written: SHIMS.map((h) => `.git/hooks/${h}`),
      unchanged: [],
      mergeDrivers: [{ name: "widget-index", action: "installed" }],
      snippet: null,
      notes: [],
    });
    expect(first.registrations.map((x) => x.hook)).toEqual(SHIMS);
    expect(await readFile(join(r.git.gitDir, "hooks/pre-commit"), "utf8")).toContain(
      '# ark-register-nopath: {"tool":"ark","argv":["hooks","run","pre-commit"],"version":"1.2.3"}',
    );
    expect(config(r, "merge.widget-index.driver")).toContain(
      "ark_run ark widget index --merge -- %O %A %B",
    );
    const second = await installArkHooks(r.git, [l], { running: "1.2.3", replace: ["widget"] });
    expect(second).toMatchObject({
      written: [],
      unchanged: SHIMS.map((h) => `.git/hooks/${h}`),
      mergeDrivers: [{ name: "widget-index", action: "unchanged" }],
    });
  });

  it("replaces the old registrations and driver, keeping commitlint and a driver that isn't ark's", async () => {
    const r = await repo({ "widget.toml": COMMITTED });
    const l = await logOf(r);
    const hooks = join(r.git.gitDir, "hooks");
    await legacyInstallHooks(hooks, {
      tool: "widget",
      commands: arkHookCommands(),
      version: "0.12.0",
    });
    await legacyInstallHooks(hooks, { tool: "commitlint", commands: { "commit-msg": ["{args}"] } });
    await installMergeDriver(r.git, { tool: "widget", version: "0.12.0" });
    const out = await installArkHooks(r.git, [l], { running: "1.2.3", replace: ["widget"] });
    expect(out.mergeDrivers).toEqual([{ name: "widget-index", action: "updated" }]);
    const commitMsg = await readFile(join(hooks, "commit-msg"), "utf8");
    expect(commitMsg).toContain('"tool":"commitlint"');
    expect(commitMsg).toContain('# ark-register-nopath: {"tool":"ark"');
    expect(commitMsg).not.toContain('"tool":"widget"');

    const other = await repo({ "widget.toml": COMMITTED });
    execFileSync("git", ["config", "--local", "merge.widget-index.driver", "mine %A"], {
      cwd: other.root,
      env: { ...process.env, ...other.env },
    });
    const kept = await installArkHooks(other.git, [await logOf(other)], {
      running: "1.2.3",
      replace: ["widget"],
    });
    expect(kept.mergeDrivers).toEqual([{ name: "widget-index", action: "foreign" }]);
    expect(kept.notes).toHaveLength(1);
    expect(kept.notes[0]).toContain("merge driver widget-index is set in this clone's git config");
    expect(config(other, "merge.widget-index.driver")).toBe("mine %A");
  });

  it("writes no driver for a log that doesn't commit its index", async () => {
    const r = await repo();
    const out = await installArkHooks(r.git, [await logOf(r)], {
      running: "1.2.3",
      replace: ["widget"],
    });
    expect(out.mergeDrivers).toEqual([]);
    expect(config(r, "merge.widget-index.driver")).toBeNull();
  });

  it("pins nothing when no exact version is known", async () => {
    const r = await repo();
    await installArkHooks(r.git, [await logOf(r)], { running: "next", replace: [] });
    const text = await readFile(join(r.git.gitDir, "hooks/pre-commit"), "utf8");
    expect(text).toContain(
      '# ark-register-nopath: {"tool":"ark","argv":["hooks","run","pre-commit"]}',
    );
  });

  it("writes the driver, then throws for core.hooksPath, naming ark's print command", async () => {
    const r = await repo({ "widget.toml": COMMITTED });
    execFileSync("git", ["config", "core.hooksPath", ".githooks"], {
      cwd: r.root,
      env: { ...process.env, ...r.env },
    });
    const err = await installArkHooks(r.git, [await logOf(r)], {
      running: "1.2.3",
      replace: [],
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HookConflictError);
    expect((err as Error).message).toBe(
      "core.hooksPath is set, so another tool manages git hooks; add the commands from 'ark hooks print --manager lefthook|husky|pre-commit' to it",
    );
    expect(config(r, "merge.widget-index.driver")).toContain("ark_run ark widget");
    expect(existsSync(join(r.git.gitDir, "hooks/pre-commit"))).toBe(false);
  });
});

describe("uninstallArkHooks", () => {
  it("removes ark and the old registrations and driver, keeping commitlint and a foreign driver", async () => {
    const r = await repo({ "widget.toml": COMMITTED });
    const l = await logOf(r);
    await installHooks(r.git, { tool: "commitlint", commands: { "commit-msg": ["{args}"] } });
    await legacyInstallHooks(join(r.git.gitDir, "hooks"), {
      tool: "widget",
      commands: arkHookCommands(),
    });
    await installArkHooks(r.git, [l], { running: "1.2.3", replace: [] });
    const out = await uninstallArkHooks(r.git, [l], { replace: ["widget"] });
    expect(out).toMatchObject({
      action: "uninstall",
      written: SHIMS.map((h) => `.git/hooks/${h}`),
      mergeDrivers: [{ name: "widget-index", action: "removed" }],
    });
    const commitMsg = await readFile(join(r.git.gitDir, "hooks/commit-msg"), "utf8");
    expect(commitMsg).toContain('"tool":"commitlint"');
    expect(commitMsg).not.toContain('"tool":"ark"');
    expect(existsSync(join(r.git.gitDir, "hooks/pre-commit"))).toBe(false);
    expect(config(r, "merge.widget-index.driver")).toBeNull();

    const other = await repo({ "widget.toml": COMMITTED });
    execFileSync("git", ["config", "--local", "merge.widget-index.driver", "mine %A"], {
      cwd: other.root,
      env: { ...process.env, ...other.env },
    });
    const kept = await uninstallArkHooks(other.git, [await logOf(other)], { replace: [] });
    expect(kept.mergeDrivers).toEqual([{ name: "widget-index", action: "foreign" }]);
    expect(config(other, "merge.widget-index.driver")).toBe("mine %A");
  });
});

describe("printArkHooks", () => {
  it.each([
    ["lefthook", "npx --no-install ark hooks run pre-commit"],
    ["husky", 'ark hooks trailers "$@"'],
    [
      "pre-commit",
      "entry: \"npx --no-install ark verify --base '@{upstream}' --ref HEAD --fetch-sources\"",
    ],
  ] as const)("names ark in the %s snippet, with its four commands", async (manager, line) => {
    const r = await repo();
    const out = printArkHooks(r.git, manager);
    expect(out).toMatchObject({ format: "ark-hooks/v1", action: "print", written: [] });
    expect(out.snippet).toContain(line);
    expect(out.snippet).toContain("ark list --since ORIG_HEAD");
    expect(out.snippet).not.toMatch(/\b(adr|issues|widget)\b/);
  });
});
