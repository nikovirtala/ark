import { execFileSync } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fakeNpx } from "../testing/fake-npx.js";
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

async function drive(
  r: TempRepo,
  o: {
    tool?: (dir: string) => Promise<void>;
    version?: string;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<{ status: number | null; a: string; stderr: string }> {
  const dir = join(r.root, "d");
  await mkdir(dir, { recursive: true });
  await Promise.all([
    writeFile(join(dir, "O"), "1\n2\n3\n"),
    writeFile(join(dir, "A"), "1\nours\n3\n"),
    writeFile(join(dir, "B"), "1\ntheirs\n3\n"),
  ]);
  await o.tool?.(r.root);
  const command = mergeDriverCommand({
    tool: "fake",
    ...(o.version === undefined ? {} : { version: o.version }),
  })
    .replaceAll("%O", "d/O")
    .replaceAll("%A", "d/A")
    .replaceAll("%B", "d/B")
    .replaceAll("%L", "7")
    .replaceAll("%P", "x.md")
    .replaceAll("%S", "'%S'")
    .replaceAll("%X", "'%X'")
    .replaceAll("%Y", "'%Y'");
  let status: number | null = 0;
  let stderr = "";
  try {
    execFileSync("sh", ["-c", command], {
      cwd: r.root,
      env: { ...process.env, ...r.env, PATH: "/usr/bin:/bin", ...o.env },
      stdio: "pipe",
    });
  } catch (e) {
    status = (e as { status: number | null }).status;
    stderr = String((e as { stderr: Buffer }).stderr);
  }
  const { readFile } = await import("node:fs/promises");
  return { status, a: await readFile(join(dir, "A"), "utf8"), stderr };
}
const stub = (script: string) => async (root: string) => {
  const bin = join(root, "node_modules/.bin/fake");
  await mkdir(join(root, "node_modules/.bin"), { recursive: true });
  await writeFile(bin, `#!/bin/sh\n${script}\n`);
  await chmod(bin, 0o755);
};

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

  it("exits with the tool's 0, leaving what it wrote", async () => {
    const r = await repo();
    expect(await drive(r, { tool: stub('echo merged > "$5"; exit 0') })).toMatchObject({
      status: 0,
      a: "merged\n",
    });
  });

  it("exits 1 for the tool's 1, which has left conflict text, without merging again", async () => {
    const r = await repo();
    expect(await drive(r, { tool: stub('echo tool-conflict > "$5"; exit 1') })).toMatchObject({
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

describe("mergeDriverCommand with a version", () => {
  const PIN = "0.10.0";
  const OLD = mergeDriverCommand({ tool: "issues" });

  it("is today's command, byte for byte, without one", () => {
    expect(OLD).not.toContain("npx");
    expect(mergeDriverCommand({ tool: "issues", argv: [] })).toBe(OLD);
  });

  it("runs the exact version through npx after node_modules/.bin and the PATH", () => {
    const text = mergeDriverCommand({ tool: "issues", version: PIN });
    expect(text).toContain("      issues) pin=0.10.0 ;;");
    expect(text).toContain('npx -y -p "@nikovirtala/$tool@$pin" -c "command -v $tool"');
    expect(text).toContain("return 127");
    expect(text.indexOf("node_modules/.bin")).toBeLessThan(text.indexOf('command -v "$tool"'));
    expect(text.indexOf('command -v "$tool"')).toBeLessThan(text.indexOf("npx -y -p"));
    expect(mergeDriverCommand({ tool: "issues", version: "0.10.0" })).toBe(text);
    expect(() => mergeDriverCommand({ tool: "issues", version: "^0.10.0" })).toThrow(
      /invalid version/,
    );
  });

  describe("run with a stand-in npx", () => {
    async function drivenBy(
      script: string | null,
      o: { fail?: string; spec?: string; noise?: "stderr-after" | "stdout-before" } = {},
    ): Promise<{ status: number | null; a: string; stderr: string; log: string }> {
      const r = await createTempRepo({ files: { "README.md": "x\n" } });
      repos.push(r);
      const npx = await fakeNpx(join(r.root, ".fake"));
      if (script !== null) await npx.install(o.spec ?? "@nikovirtala/fake@0.10.0", "fake", script);
      const out = await driveWith(
        r,
        npx.env(r.env, {
          ...(o.fail === undefined ? {} : { fail: o.fail }),
          ...(o.noise === undefined ? {} : { noise: o.noise }),
        }),
      );
      const { readFile } = await import("node:fs/promises");
      return {
        ...out,
        log: await readFile(npx.log, "utf8").catch(() => ""),
      };
    }
    // `drive` is the helper above; this keeps the version and the environment in one call.
    const driveWith = (r: TempRepo, env: NodeJS.ProcessEnv) => drive(r, { version: PIN, env });

    it("exits with the tool's 0, leaving what it wrote", async () => {
      const out = await drivenBy('echo merged > "$5"; exit 0');
      expect(out).toMatchObject({ status: 0, a: "merged\n" });
      expect(out.log).toBe("npx -y -p @nikovirtala/fake@0.10.0 -c command -v fake\n");
    });

    it.each(["stderr-after", "stdout-before"] as const)(
      "finds the binary when npm prints a notice (%s)",
      async (noise) => {
        expect(await drivenBy('echo merged > "$5"; exit 0', { noise })).toMatchObject({
          status: 0,
          a: "merged\n",
        });
      },
    );

    it("exits 1 for the tool's 1, leaving its conflict text without merging again", async () => {
      expect(await drivenBy('echo tool-conflict > "$5"; exit 1')).toMatchObject({
        status: 1,
        a: "tool-conflict\n",
      });
    });

    it.each([2, 64, 127])("runs git's text merge itself for the tool's %i", async (code) => {
      const out = await drivenBy(`exit ${code}`);
      expect(out.status).toBe(1);
      expect(out.a).toBe("1\n<<<<<<< ours\nours\n=======\ntheirs\n>>>>>>> theirs\n3\n");
    });

    it("runs git's text merge, with the message and npx's error, when npx fails to fetch", async () => {
      const out = await drivenBy(null, { fail: "ECONNREFUSED" });
      expect(out.status).toBe(1);
      expect(out.a).toContain("<<<<<<< ours");
      expect(out.stderr).toContain(
        "ark merge driver: 'fake' is not installed; git merged index.md as text. Run 'fake index' after the merge",
      );
      expect(out.stderr).toContain("npm error ECONNREFUSED");
    });

    it("does the same for a version that isn't in the registry (npx exits 1 as the tool would)", async () => {
      const out = await drivenBy('echo merged > "$5"', { spec: "@nikovirtala/fake@0.10.1" });
      expect(out.status).toBe(1);
      expect(out.a).toContain("<<<<<<< ours");
      expect(out.stderr).toContain("E404");
    });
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
      version: null,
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

  it("records the version, and calls a driver of another version, or of none, outdated", async () => {
    const r = await repo();
    const at = (version?: string) => ({
      tool: "issues",
      ...(version === undefined ? {} : { version }),
    });
    expect((await installMergeDriver(r.git, at("0.10.0"))).action).toBe("installed");
    expect(await key(r, "driver")).toBe(`${mergeDriverCommand(at("0.10.0"))}\n`);
    expect(await mergeDriverState(r.git, at("0.10.0"))).toMatchObject({
      state: "current",
      version: "0.10.0",
    });
    expect(await mergeDriverState(r.git, at("0.11.0"))).toMatchObject({
      state: "outdated",
      version: "0.10.0",
    });
    expect((await installMergeDriver(r.git, at("0.10.0"))).action).toBe("unchanged");
    expect((await installMergeDriver(r.git, at("0.11.0"))).action).toBe("updated");
    // A driver an older release wrote has no version; a reinstall with one updates it.
    await installMergeDriver(r.git, at());
    expect(await mergeDriverState(r.git, at("0.11.0"))).toMatchObject({
      state: "outdated",
      version: null,
    });
    expect((await installMergeDriver(r.git, at("0.11.0"))).action).toBe("updated");
  });

  it("leaves a driver with no name alone: it isn't ark's", async () => {
    const r = await repo();
    await r.git.run(["config", "--local", "merge.issues-index.driver", "mine %A"]);
    expect((await installMergeDriver(r.git, { tool: "issues" })).action).toBe("foreign");
    expect(await key(r, "driver")).toBe("mine %A\n");
  });
});

// ARK-42 and ARK-45 (?149): the driver keeps its name and runs `ark <tool> index --merge`.
describe("a driver that `ark` runs", () => {
  const ark = { tool: "adr", runner: "ark", version: "1.2.3" } as const;

  it("runs `ark <tool> index --merge`, with the root prefix after the tool's name", () => {
    expect(mergeDriverCommand(ark)).toContain(
      "ark_run ark adr index --merge -- %O %A %B %L %P %S %X %Y",
    );
    expect(mergeDriverCommand({ ...ark, argv: ["--root", "my docs/adr"] })).toContain(
      "ark_run ark adr '--root' 'my docs/adr' index --merge --",
    );
    expect(mergeDriverName("adr")).toBe("adr-index");
  });

  it("skips the PATH for ark, falls back to npx at @nikovirtala/ark and then to git's text merge", () => {
    const text = mergeDriverCommand(ark);
    expect(text).toContain(
      '  elif [ "$tool" != ark ] && command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"',
    );
    expect(text).toContain("      ark) pin=1.2.3 ;;");
    expect(text).toContain('npx -y -p "@nikovirtala/$tool@$pin"');
    expect(text).toContain("git merge-file --marker-size=%L -L ours -L base -L theirs %A %O %B");
  });

  it("leaves a driver that runs the tool itself as it was written", () => {
    const text = mergeDriverCommand({ tool: "adr", version: "1.2.3" });
    expect(text).toContain("ark_run adr index --merge --");
    expect(text).toContain('  elif command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"');
  });

  it("never runs an ark on the PATH: it merges as text, naming ark", async () => {
    const r = await repo();
    const bin = join(r.root, "path");
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, "ark"), `#!/bin/sh\necho ran >> "${r.root}/foreign-ark"\nexit 0\n`);
    await chmod(join(bin, "ark"), 0o755);
    const command = mergeDriverCommand({ tool: "adr", runner: "ark" });
    const dir = join(r.root, "d");
    await mkdir(dir, { recursive: true });
    await Promise.all([
      writeFile(join(dir, "O"), "1\n2\n3\n"),
      writeFile(join(dir, "A"), "1\nours\n3\n"),
      writeFile(join(dir, "B"), "1\ntheirs\n3\n"),
    ]);
    let status: number | null = 0;
    let stderr = "";
    try {
      execFileSync(
        "sh",
        [
          "-c",
          command
            .replaceAll("%O", "d/O")
            .replaceAll("%A", "d/A")
            .replaceAll("%B", "d/B")
            .replaceAll("%L", "7")
            .replaceAll("%P", "x")
            .replaceAll("%S", "s")
            .replaceAll("%X", "x")
            .replaceAll("%Y", "y"),
        ],
        {
          cwd: r.root,
          env: { ...process.env, ...r.env, PATH: `${bin}:/usr/bin:/bin` },
          stdio: "pipe",
        },
      );
    } catch (e) {
      status = (e as { status: number | null }).status;
      stderr = String((e as { stderr: Buffer }).stderr);
    }
    // The text merge found the conflict, as without a driver.
    expect(status).toBe(1);
    expect(stderr).toContain("ark merge driver: 'ark' is not installed");
    const { existsSync } = await import("node:fs");
    expect(existsSync(join(r.root, "foreign-ark"))).toBe(false);
  });

  it("calls a driver that ran `adr` outdated, updates it to run ark, and keeps its name", async () => {
    const r = await repo();
    const old = { tool: "adr", version: "0.12.0" } as const;
    expect(await installMergeDriver(r.git, old)).toEqual({
      name: "adr-index",
      action: "installed",
    });
    expect(await mergeDriverState(r.git, ark)).toMatchObject({
      name: "adr-index",
      state: "outdated",
      version: null,
    });
    expect(await installMergeDriver(r.git, ark)).toEqual({ name: "adr-index", action: "updated" });
    expect(await mergeDriverState(r.git, ark)).toEqual({
      name: "adr-index",
      state: "current",
      version: "1.2.3",
    });
    expect(await installMergeDriver(r.git, ark)).toEqual({
      name: "adr-index",
      action: "unchanged",
    });
    const driver = execFileSync("git", ["config", "--local", "merge.adr-index.driver"], {
      cwd: r.root,
      env: { ...process.env, ...r.env },
    }).toString();
    expect(driver).toContain("ark_run ark adr index --merge --");
    // Going back, as 0.12.0's own install would, is an update too.
    expect(await installMergeDriver(r.git, old)).toEqual({ name: "adr-index", action: "updated" });
  });

  it("leaves a driver of that name that isn't ark's alone", async () => {
    const r = await repo();
    execFileSync("git", ["config", "--local", "merge.adr-index.driver", "mine %A"], {
      cwd: r.root,
      env: { ...process.env, ...r.env },
    });
    expect(await mergeDriverState(r.git, ark)).toMatchObject({ state: "foreign" });
    expect(await installMergeDriver(r.git, ark)).toEqual({ name: "adr-index", action: "foreign" });
    expect(await uninstallMergeDriver(r.git, { tool: "adr" })).toEqual({
      name: "adr-index",
      action: "foreign",
    });
  });
});
