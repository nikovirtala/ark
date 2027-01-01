import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { legacyInstallHooks } from "../testing/legacy-hooks-0-12.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import { installHooks, readHookRegistry, uninstallHooks } from "./install.js";
import { HOOK_NAMES, type HookName, parseShim, renderShim } from "./shim.js";

const run = promisify(execFile);

// ARK-41 and ARK-45 (?149): `ark` is looked for in node_modules/.bin and then through npx, never
// on the PATH, in a shim that also registers `commitlint`, whose lookup is the usual one. And a
// 0.12.0 `adr hooks install` on such a shim (the frozen copy in testing/legacy-hooks-0-12.ts)
// can't turn the registration into one that looks on the PATH.

const ARK_COMMANDS: Partial<Record<HookName, readonly string[]>> = {
  "pre-commit": ["hooks", "run", "pre-commit"],
  "commit-msg": ["hooks", "trailers", "{args}"],
  "pre-push": ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
  "post-merge": ["list", "--since", "ORIG_HEAD"],
};
/** What `adr hooks install` and `issues hooks install` of 0.12.0 register, after the tool's name. */
const OLD_COMMANDS = ARK_COMMANDS;
const COMMITLINT = { "commit-msg": ["--edit", "{args}"] } as const;

let dir: string;
let repo: TempRepo;
/** Where the stubs write a line each time they run. */
let ran: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ark-registration-"));
  ran = join(dir, "ran");
  repo = await createTempRepo({ files: { "README.md": "x\n" } });
});
afterEach(async () => {
  await repo.dispose();
  await rm(dir, { recursive: true, force: true });
});

async function script(path: string, body: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
}

/** A program named `name` on the PATH that writes `<name>` to the marker file and exits `code`. */
async function onPath(name: string, code: number): Promise<void> {
  await script(join(dir, "path", name), `echo "${name} $*" >> "${ran}"; exit ${code}`);
}

/** `<work tree>/node_modules/.bin/<name>`, which runs without failing. */
async function installed(name: string): Promise<void> {
  await script(join(repo.root, "node_modules/.bin", name), `echo "local ${name} $*" >> "${ran}"`);
}

const marks = async (): Promise<string[]> =>
  (await readFile(ran, "utf8").catch(() => "")).split("\n").filter(Boolean);

/** Runs the shim of `hook` as git does: in the work tree, with a PATH that has the foreign programs. */
async function runHook(hook: HookName, ...args: string[]) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...process.env, ...repo.env })) {
    if (v !== undefined) env[k] = v;
  }
  env.PATH = `${join(dir, "path")}:/usr/bin:/bin`;
  return run("sh", [join(repo.git.gitDir, "hooks", hook), ...args], {
    cwd: repo.root,
    env,
  }).then(
    (r) => ({ code: 0, stderr: r.stderr }),
    (e: { code: number; stderr: string }) => ({ code: e.code, stderr: e.stderr }),
  );
}

const shim = (hook: HookName) => readFile(join(repo.git.gitDir, "hooks", hook), "utf8");
const toolsOf = async () => (await readHookRegistry(repo.git)).map((r) => `${r.hook}:${r.tool}`);

describe("a shim that registers ark", () => {
  it("writes ark on a register line that a reader of `# ark-register: ` lines doesn't see", () => {
    const text = renderShim("commit-msg", [
      { tool: "ark", hook: "commit-msg", argv: ["hooks", "trailers", "{args}"], version: "1.2.3" },
      { tool: "commitlint", hook: "commit-msg", argv: ["--edit", "{args}"] },
    ]);
    const lines = text.split("\n");
    expect(lines).toContain(
      '# ark-register-nopath: {"tool":"ark","argv":["hooks","trailers","{args}"],"version":"1.2.3"}',
    );
    expect(lines).toContain('# ark-register: {"tool":"commitlint","argv":["--edit","{args}"]}');
    expect(lines.filter((l) => l.startsWith("# ark-register: "))).toHaveLength(1);
    expect(lines).toContain(
      '  elif [ "$tool" != ark ] && command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"',
    );
    expect(lines).toContain("      ark) pin=1.2.3 ;;");
  });

  it("keeps the lookup of a shim without ark as it was, byte for byte", () => {
    const text = renderShim("commit-msg", [
      { tool: "commitlint", hook: "commit-msg", argv: ["--edit", "{args}"] },
    ]);
    expect(text).toContain('  elif command -v "$tool" >/dev/null 2>&1; then "$tool" "$@"\n');
    expect(text).not.toContain("nopath");
  });

  it("is read back with the registration's tool, argv and version, skipPath set for ark only", () => {
    const regs = [
      { tool: "ark", hook: "pre-push" as const, argv: ["verify"], version: "1.2.3" },
      { tool: "commitlint", hook: "pre-push" as const, argv: ["x"] },
    ];
    expect(parseShim(renderShim("pre-push", regs))).toEqual([
      { ...regs[0], skipPath: true },
      regs[1],
    ]);
  });

  it("reads a `# ark-register: ` line of ark as one that skips the PATH, and writes it as such", () => {
    const text = renderShim("pre-commit", [
      { tool: "ark", hook: "pre-commit", argv: ["verify"], version: "1.2.3" },
    ]).replace("# ark-register-nopath: ", "# ark-register: ");
    const again = renderShim("pre-commit", parseShim(text) ?? []);
    expect(again).toContain("# ark-register-nopath: ");
    expect(again).not.toContain("# ark-register: ");
  });
});

describe("running the shims with another `ark` on the PATH (ARK-45)", () => {
  beforeEach(async () => {
    await onPath("ark", 99);
    await onPath("commitlint", 0);
    await installHooks(repo.git, { tool: "commitlint", commands: COMMITLINT });
    const r = await installHooks(repo.git, {
      tool: "ark",
      commands: ARK_COMMANDS,
      version: "1.2.3",
    });
    expect(r.conflicts).toEqual([]);
  });

  it("registers ark and commitlint in commit-msg, and runs neither the foreign ark nor anything else when ark isn't installed", async () => {
    expect(await toolsOf()).toContain("commit-msg:ark");
    expect(await toolsOf()).toContain("commit-msg:commitlint");
    const r = await runHook("commit-msg", "MSG");
    // No node_modules/.bin/ark, and no npx on this PATH: the hook fails, naming ark.
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(
      "ark hooks: 'ark' is registered for commit-msg but not installed; install it or run 'ark hooks uninstall'",
    );
    // commitlint, which may be on the PATH, ran; the foreign ark didn't.
    expect(await marks()).toEqual(["commitlint --edit MSG"]);
  });

  it.each(HOOK_NAMES)(
    "runs the ark of node_modules/.bin in %s and never the one on the PATH",
    async (hook) => {
      await installed("ark");
      const r = await runHook(hook, "MSG");
      expect(r.code).toBe(0);
      const all = await marks();
      expect(all.filter((m) => m.startsWith("local ark "))).toHaveLength(1);
      expect(all.filter((m) => m.startsWith("ark "))).toEqual([]);
    },
  );
});

describe("a 0.12.0 install on a shim that ark wrote", () => {
  const hooksDir = () => join(repo.git.gitDir, "hooks");
  const legacy = (tool: string) =>
    tool === "commitlint"
      ? legacyInstallHooks(hooksDir(), { tool, commands: COMMITLINT })
      : legacyInstallHooks(hooksDir(), { tool, commands: OLD_COMMANDS, version: "0.12.0" });
  const arkInstall = () =>
    installHooks(repo.git, {
      tool: "ark",
      commands: ARK_COMMANDS,
      replace: ["adr", "issues"],
      version: "1.2.3",
    });
  const ARK_STATE = [
    "pre-commit:ark",
    "commit-msg:ark",
    "commit-msg:commitlint",
    "pre-push:ark",
    "post-merge:ark",
  ];

  beforeEach(async () => {
    await onPath("ark", 99);
    await onPath("adr", 0);
    await onPath("commitlint", 0);
    await installed("ark");
  });

  /** Runs every shim that exists, as git would, with the foreign ark on the PATH. */
  async function runAll(): Promise<void> {
    for (const hook of HOOK_NAMES) {
      if ((await shim(hook).catch(() => null)) !== null) await runHook(hook, "MSG");
    }
  }
  const foreignRuns = async () => (await marks()).filter((m) => m.startsWith("ark "));

  it("keeps commitlint, writes no ark_run of ark, and ark's install restores ark and drops adr and issues, with the foreign ark never run", async () => {
    // A clone with the old hooks: adr, issues and commitlint.
    await legacy("adr");
    await legacy("issues");
    await legacy("commitlint");
    expect((await toolsOf()).filter((t) => t.endsWith(":ark"))).toEqual([]);

    // (a) ark's install: ark and commitlint, nothing of adr and issues; a second changes nothing.
    expect((await arkInstall()).conflicts).toEqual([]);
    expect(await toolsOf()).toEqual(ARK_STATE);
    await runAll();
    const afterArk = await Promise.all(HOOK_NAMES.map(shim));
    expect((await arkInstall()).written).toEqual([]);
    expect(await Promise.all(HOOK_NAMES.map(shim))).toEqual(afterArk);

    // (b) 0.12.0's install of adr: no error, commitlint kept, no ark_run of ark anywhere.
    await legacy("adr");
    const texts = await Promise.all(HOOK_NAMES.map(shim));
    expect(texts.join("\n")).not.toMatch(/ark_run 'ark'/);
    expect(texts.join("\n")).not.toContain("nopath");
    expect(await toolsOf()).toEqual([
      "pre-commit:adr",
      "commit-msg:adr",
      "commit-msg:commitlint",
      "pre-push:adr",
      "post-merge:adr",
    ]);
    await runAll();

    // (c) ark's install again: adr is gone, ark is back, commitlint stays, the same bytes as (a).
    expect((await arkInstall()).conflicts).toEqual([]);
    expect(await toolsOf()).toEqual(ARK_STATE);
    expect(await Promise.all(HOOK_NAMES.map(shim))).toEqual(afterArk);
    await runAll();

    expect(await foreignRuns()).toEqual([]);
    // The ark that did run is the one in node_modules/.bin, in each step.
    expect((await marks()).filter((m) => m.startsWith("local ark ")).length).toBeGreaterThan(0);
  });

  it("drops ark from a shim that a 0.12.0 issues install rewrites, and never runs the foreign ark", async () => {
    await arkInstall();
    await legacy("issues");
    expect(await toolsOf()).not.toContain("pre-commit:ark");
    await rm(join(repo.root, "node_modules"), { recursive: true });
    await onPath("issues", 0);
    await runAll();
    expect(await foreignRuns()).toEqual([]);
  });

  it("removes ark, and the adr and issues of an older install, with uninstall, keeping commitlint", async () => {
    await legacy("adr");
    await legacy("commitlint");
    await installHooks(repo.git, { tool: "ark", commands: ARK_COMMANDS, version: "1.2.3" });
    expect(await toolsOf()).toContain("commit-msg:adr");
    const r = await uninstallHooks(repo.git, { tool: "ark", also: ["adr", "issues"] });
    expect(r.written.length).toBeGreaterThan(0);
    expect(await toolsOf()).toEqual(["commit-msg:commitlint"]);
    await expect(readFile(join(hooksDir(), "pre-commit"), "utf8")).rejects.toThrow();
  });
});
