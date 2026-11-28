import { execFileSync } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import {
  installMergeDriver,
  mergeDriverAttributeLine,
  mergeDriverCommand,
  mergeDriverName,
  mergeDriverState,
  uninstallMergeDriver,
} from "./merge-driver.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function repo(): Promise<TempRepo> {
  const r = await createTempRepo({ files: { "README.md": "x\n" } });
  repos.push(r);
  return r;
}

describe("names and attribute lines", () => {
  it("names the driver <tool>-index and the attribute line after the log's root", () => {
    expect(mergeDriverName("issues")).toBe("issues-index");
    expect(mergeDriverAttributeLine({ tool: "issues", root: "docs/issues" })).toBe(
      "docs/issues/index.md merge=issues-index",
    );
    expect(() => mergeDriverName("Bad Tool")).toThrow(/invalid tool name/);
  });
});

describe("mergeDriverCommand", () => {
  it("runs the tool through the shim's ark_run, with git's text merge as the last resort", () => {
    const text = mergeDriverCommand({ tool: "issues" });
    expect(text).toContain("ark_run issues index --merge -- %O %A %B %L %P %S %X %Y");
    expect(text).toContain('"$top/node_modules/.bin/$tool"');
    expect(text).toContain("return 127");
    expect(text).toContain("git merge-file --marker-size=%L -L ours -L base -L theirs %A %O %B");
  });

  it("quotes the tool's own arguments", () => {
    expect(mergeDriverCommand({ tool: "adr", argv: ["--root", "my docs/adr"] })).toContain(
      "ark_run adr '--root' 'my docs/adr' index --merge --",
    );
  });

  async function drive(
    r: TempRepo,
    o: { tool?: (dir: string) => Promise<void> } = {},
  ): Promise<{ status: number | null; a: string }> {
    const dir = join(r.root, "d");
    await mkdir(dir, { recursive: true });
    await Promise.all([
      writeFile(join(dir, "O"), "1\n2\n3\n"),
      writeFile(join(dir, "A"), "1\nours\n3\n"),
      writeFile(join(dir, "B"), "1\ntheirs\n3\n"),
    ]);
    await o.tool?.(r.root);
    const command = mergeDriverCommand({ tool: "fake" })
      .replaceAll("%O", "d/O")
      .replaceAll("%A", "d/A")
      .replaceAll("%B", "d/B")
      .replaceAll("%L", "7")
      .replaceAll("%P", "x.md")
      .replaceAll("%S", "'%S'")
      .replaceAll("%X", "'%X'")
      .replaceAll("%Y", "'%Y'");
    let status: number | null = 0;
    try {
      execFileSync("sh", ["-c", command], {
        cwd: r.root,
        env: { ...process.env, ...r.env, PATH: "/usr/bin:/bin" },
        stdio: "pipe",
      });
    } catch (e) {
      status = (e as { status: number | null }).status;
    }
    const { readFile } = await import("node:fs/promises");
    return { status, a: await readFile(join(dir, "A"), "utf8") };
  }
  const stub = (script: string) => async (root: string) => {
    const bin = join(root, "node_modules/.bin/fake");
    await mkdir(join(root, "node_modules/.bin"), { recursive: true });
    await writeFile(bin, `#!/bin/sh\n${script}\n`);
    await chmod(bin, 0o755);
  };

  it("exits with the tool's 0, leaving what it wrote", async () => {
    const r = await repo();
    expect(await drive(r, { tool: stub('echo merged > "$5"; exit 0') })).toEqual({
      status: 0,
      a: "merged\n",
    });
  });

  it("exits 1 for the tool's 1, which has left conflict text, without merging again", async () => {
    const r = await repo();
    expect(await drive(r, { tool: stub('echo tool-conflict > "$5"; exit 1') })).toEqual({
      status: 1,
      a: "tool-conflict\n",
    });
  });

  it.each([
    ["isn't installed", undefined],
    ["fails", stub("exit 2")],
    ["crashes", stub("kill -SEGV $$")],
  ])("runs git's text merge itself when the tool %s", async (_name, tool) => {
    const r = await repo();
    const out = await drive(r, tool === undefined ? {} : { tool });
    expect(out.status).toBe(1);
    expect(out.a).toBe("1\n<<<<<<< ours\nours\n=======\ntheirs\n>>>>>>> theirs\n3\n");
  });
});

describe("install, state and uninstall", () => {
  const key = async (r: TempRepo, k: string) =>
    Buffer.from(
      (
        await r.git.run(["config", "--local", "--get", `merge.issues-index.${k}`], {
          okCodes: [0, 1],
        })
      ).stdout,
    ).toString("utf8");

  it("sets name, driver and recursive in the local config, and removes them", async () => {
    const r = await repo();
    expect(await mergeDriverState(r.git, { tool: "issues" })).toEqual({
      name: "issues-index",
      state: "absent",
    });
    expect(await installMergeDriver(r.git, { tool: "issues" })).toEqual({
      name: "issues-index",
      action: "installed",
    });
    expect(await key(r, "name")).toBe("ark issues index merge driver\n");
    expect(await key(r, "recursive")).toBe("text\n");
    expect(await key(r, "driver")).toBe(`${mergeDriverCommand({ tool: "issues" })}\n`);
    expect((await mergeDriverState(r.git, { tool: "issues" })).state).toBe("current");
    expect((await installMergeDriver(r.git, { tool: "issues" })).action).toBe("unchanged");
    expect(await uninstallMergeDriver(r.git, { tool: "issues" })).toEqual({
      name: "issues-index",
      action: "removed",
    });
    expect((await uninstallMergeDriver(r.git, { tool: "issues" })).action).toBe("absent");
    expect(await key(r, "driver")).toBe("");
  });

  it("calls a changed command outdated and a driver of another name foreign", async () => {
    const r = await repo();
    await installMergeDriver(r.git, { tool: "issues" });
    await r.git.run(["config", "--local", "merge.issues-index.driver", "echo old"]);
    expect((await mergeDriverState(r.git, { tool: "issues" })).state).toBe("outdated");
    expect((await installMergeDriver(r.git, { tool: "issues" })).action).toBe("updated");
    await r.git.run(["config", "--local", "merge.issues-index.name", "my driver"]);
    expect((await mergeDriverState(r.git, { tool: "issues" })).state).toBe("foreign");
    expect((await installMergeDriver(r.git, { tool: "issues" })).action).toBe("foreign");
  });

  it("leaves a driver with no name alone: it isn't ark's", async () => {
    const r = await repo();
    await r.git.run(["config", "--local", "merge.issues-index.driver", "mine %A"]);
    expect((await installMergeDriver(r.git, { tool: "issues" })).action).toBe("foreign");
    expect(await key(r, "driver")).toBe("mine %A\n");
  });
});
