import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HookConflictError } from "../errors.js";
import { exampleMachineKind as kind } from "../testing/example-machine-kind.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import {
  installToolHooks,
  printToolHooks,
  toolHookCommands,
  toolHooksResult,
  uninstallToolHooks,
} from "./tool-hooks.js";
import { openToolLog } from "./tool-log.js";

const SPEC = { tool: "widget", format: "widget-hooks/v1" } as const;

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function repo(files: Record<string, string> = { "README.md": "x\n" }): Promise<TempRepo> {
  const r = await createTempRepo({ files });
  repos.push(r);
  return r;
}
const open = (r: TempRepo, root?: string) =>
  openToolLog({
    cwd: r.root,
    tool: "widget",
    kind,
    root: root ?? null,
    gitOptions: { env: r.env },
  });

const REGISTRATIONS = [
  { hook: "pre-commit", argv: ["hooks", "run", "pre-commit"] },
  { hook: "commit-msg", argv: ["hooks", "trailers", "{args}"] },
  {
    hook: "pre-push",
    argv: ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
  },
  { hook: "post-merge", argv: ["list", "--since", "ORIG_HEAD"] },
];

describe("toolHookCommands", () => {
  it("passes --root only when neither the repo config nor the default root finds it", async () => {
    const r = await repo();
    expect(toolHookCommands(await open(r), "widget")["pre-commit"]).toEqual([
      "hooks",
      "run",
      "pre-commit",
    ]);
    expect(toolHookCommands(await open(r, "other"), "widget")["commit-msg"]).toEqual([
      "--root",
      "other",
      "hooks",
      "trailers",
      "{args}",
    ]);
    const configured = await repo({ "widget.toml": '[log]\nroot = "other"\n' });
    expect(toolHookCommands(await open(configured), "widget")["post-merge"]).toEqual([
      "list",
      "--since",
      "ORIG_HEAD",
    ]);
  });
});

describe("installToolHooks, uninstallToolHooks and printToolHooks", () => {
  it("install writes the shims and lists them repo-relative in hook order", async () => {
    const r = await repo();
    const log = await open(r);
    const doc = await installToolHooks(log, SPEC);
    expect(doc).toEqual({
      format: "widget-hooks/v1",
      action: "install",
      written: [
        ".git/hooks/pre-commit",
        ".git/hooks/commit-msg",
        ".git/hooks/pre-push",
        ".git/hooks/post-merge",
      ],
      unchanged: [],
      registrations: REGISTRATIONS,
      mergeDriver: null,
      snippet: null,
      trailers: [],
    });
    expect(await readFile(join(r.git.gitDir, "hooks/commit-msg"), "utf8")).toContain("widget");
    const again = await installToolHooks(log, SPEC);
    expect(again.written).toEqual([]);
    expect(again.unchanged).toHaveLength(4);
    const removed = await uninstallToolHooks(log, SPEC);
    expect(removed).toMatchObject({
      action: "uninstall",
      written: doc.written,
      registrations: REGISTRATIONS,
    });
  });

  it("install throws on a foreign hook after writing the rest", async () => {
    const r = await repo();
    await r.write(".git/hooks/pre-push", "#!/bin/sh\nexit 0\n");
    await expect(installToolHooks(await open(r), SPEC)).rejects.toBeInstanceOf(HookConflictError);
  });

  describe("with [log] index = committed", () => {
    const files = {
      "README.md": "x\n",
      "widget.toml": '[log]\nindex = "committed"\n',
    };
    const driver = async (r: TempRepo, key: string) => {
      const out = await r.git.run(["config", "--local", "--get", `merge.widget-index.${key}`], {
        okCodes: [0, 1],
      });
      return Buffer.from(out.stdout).toString("utf8");
    };

    it("install sets the clone's merge driver, and uninstall removes it", async () => {
      const r = await repo(files);
      const log = await open(r);
      const doc = await installToolHooks(log, SPEC);
      expect(doc.mergeDriver).toEqual({ name: "widget-index", action: "installed" });
      expect(await driver(r, "recursive")).toBe("text\n");
      expect(await driver(r, "driver")).toContain(
        "ark_run widget index --merge -- %O %A %B %L %P %S %X %Y",
      );
      expect((await installToolHooks(log, SPEC)).mergeDriver?.action).toBe("unchanged");
      const removed = await uninstallToolHooks(log, SPEC);
      expect(removed.mergeDriver).toEqual({ name: "widget-index", action: "removed" });
      expect(await driver(r, "driver")).toBe("");
      expect((await uninstallToolHooks(log, SPEC)).mergeDriver?.action).toBe("absent");
    });

    it("with a version, records it in the shims and the driver; reinstalling keeps it", async () => {
      const r = await repo(files);
      const log = await open(r);
      const doc = await installToolHooks(log, SPEC, { version: "1.2.3" });
      expect(doc.mergeDriver?.action).toBe("installed");
      expect(await driver(r, "driver")).toContain("widget) pin=1.2.3 ;;");
      expect(await readFile(join(r.git.gitDir, "hooks/pre-commit"), "utf8")).toContain(
        '"tool":"widget","argv":["hooks","run","pre-commit"],"version":"1.2.3"',
      );
      const again = await installToolHooks(log, SPEC, { version: "1.2.3" });
      expect(again.written).toEqual([]);
      expect(again.mergeDriver?.action).toBe("unchanged");
      // Without a version (a caller that has none) the registrations lose theirs: today's shim.
      await installToolHooks(log, SPEC);
      expect(await readFile(join(r.git.gitDir, "hooks/pre-commit"), "utf8")).not.toContain(
        "version",
      );
    });

    it("updates an out-of-date driver and leaves one that isn't ark's, with a note", async () => {
      const r = await repo(files);
      const log = await open(r);
      await installToolHooks(log, SPEC);
      await r.git.run(["config", "--local", "merge.widget-index.driver", "old"]);
      expect((await installToolHooks(log, SPEC)).mergeDriver?.action).toBe("updated");
      await r.git.run(["config", "--local", "merge.widget-index.name", "mine"]);
      await r.git.run(["config", "--local", "merge.widget-index.driver", "mine %A"]);
      const doc = await installToolHooks(log, SPEC);
      expect(doc.mergeDriver?.action).toBe("foreign");
      expect(doc.notes?.[0]).toContain("wasn't written by widget");
      expect(await driver(r, "driver")).toBe("mine %A\n");
      expect((await uninstallToolHooks(log, SPEC)).mergeDriver?.action).toBe("foreign");
      expect(await driver(r, "driver")).toBe("mine %A\n");
    });

    it("installs the driver even when core.hooksPath keeps the hooks out", async () => {
      const r = await repo(files);
      await r.git.run(["config", "core.hooksPath", ".husky"]);
      await expect(installToolHooks(await open(r), SPEC)).rejects.toBeInstanceOf(HookConflictError);
      expect(await driver(r, "name")).toContain("ark widget index");
    });

    it("passes --root when the tool can't find the root without it", async () => {
      const r = await repo({
        "README.md": "x\n",
        "other/widget.toml": '[log]\nindex = "committed"\n',
      });
      await installToolHooks(await open(r, "other"), SPEC);
      expect(await driver(r, "driver")).toContain("ark_run widget '--root' 'other' index --merge");
    });
  });

  it("print gives the manager snippet of the tool's registrations", async () => {
    const r = await repo();
    const doc = printToolHooks(await open(r), SPEC, "lefthook");
    expect(doc).toMatchObject({ action: "print", written: [], registrations: REGISTRATIONS });
    expect(doc.snippet).toContain("widget hooks trailers");
  });

  it("toolHooksResult carries the trailers", async () => {
    const r = await repo();
    const doc = toolHooksResult(await open(r), SPEC, "trailers", null, {
      trailers: [["Widget", "aaaaaaaa"]],
    });
    expect(doc).toMatchObject({
      action: "trailers",
      snippet: null,
      trailers: [["Widget", "aaaaaaaa"]],
    });
  });
});
