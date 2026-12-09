import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { installToolHooks } from "../surfaces/tool-hooks.js";
import { openToolLog } from "../surfaces/tool-log.js";
import { exampleMachineKind as kind } from "../testing/example-machine-kind.js";
import { type LocalRegistry, localRegistry, packPackage } from "../testing/local-registry.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";
import { installMergeDriver } from "./merge-driver.js";

const exec = promisify(execFile);

/**
 * A tool that exists only as a package in a registry: no `node_modules`, nothing on the PATH. It
 * records every call and its own version; as a merge driver it keeps the union of both sides'
 * lines (`index --merge -- %O %A %B …`).
 */
const WIDGET = `#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const argv = process.argv.slice(2);
if (argv[0] === "index" && argv[1] === "--merge") {
  const [, a, b] = argv.slice(3);
  const lines = (f) => readFileSync(f, "utf8").split("\\n").filter(Boolean);
  writeFileSync(a, [...new Set([...lines(a), ...lines(b)])].sort().join("\\n") + "\\n");
  appendFileSync(".git/ark-ran", \`widget \${version} index --merge\\n\`);
  process.exit(0);
}
appendFileSync(".git/ark-ran", \`widget \${version} \${argv.slice(0, 2).join(" ")}\\n\`);
`;

const PIN = "1.2.3";
const SPEC = { tool: "widget", format: "widget-hooks/v1" } as const;
const FILES = {
  "README.md": "x\n",
  "widget.toml": '[log]\nindex = "committed"\n',
  ".gitattributes": "log/index.md merge=widget-index\n",
  "log/index.md": "# Index\n- a\n",
};

let scratch: string;
let registry: LocalRegistry;
const repos: TempRepo[] = [];

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "ark-npx-"));
  const pack = (version: string) =>
    packPackage({
      dir: join(scratch, `pack-${version}`),
      name: "@nikovirtala/widget",
      version,
      bin: { widget: "bin.js" },
      files: { "bin.js": WIDGET },
    });
  await Promise.all(
    ["pack-1.2.3", "pack-1.2.4"].map((d) => mkdir(join(scratch, d), { recursive: true })),
  );
  await Promise.all(["npmrc", "npmrc-global"].map((f) => writeFile(join(scratch, f), "")));
  registry = await localRegistry([await pack(PIN), await pack("1.2.4")]);
});
afterAll(async () => {
  await registry.close();
  await rm(scratch, { recursive: true, force: true });
});
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

/** The environment git runs hooks with: npm and npx pointed at the local registry, offline. */
function envOf(r: TempRepo): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(r.env)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return {
    ...env,
    HOME: scratch,
    npm_config_registry: registry.url,
    npm_config_cache: join(scratch, "npm-cache"),
    npm_config_userconfig: join(scratch, "npmrc"),
    npm_config_globalconfig: join(scratch, "npmrc-global"),
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
    npm_config_progress: "false",
  };
}

interface Clone {
  readonly r: TempRepo;
  git(...args: string[]): Promise<{ stdout: string; stderr: string }>;
  ran(): Promise<string[]>;
}

/** A clone of `FILES` with a bare remote, no `node_modules`, and no `widget` on the PATH. */
async function clone(): Promise<Clone> {
  const remote = await createTempRepo({ bare: true });
  const r = await createTempRepo({ files: FILES });
  repos.push(remote, r);
  const env = envOf(r);
  const git = (...args: string[]) => exec("git", args, { cwd: r.root, env });
  await git("remote", "add", "origin", remote.root);
  await git("push", "-q", "-u", "origin", "main");
  await expect(exec("sh", ["-c", "command -v widget"], { env })).rejects.toThrow();
  await expect(readFile(join(r.root, "node_modules"))).rejects.toThrow();
  return {
    r,
    git,
    async ran() {
      const path = join(r.root, ".git/ark-ran");
      const lines = (await readFile(path, "utf8").catch(() => "")).split("\n").filter(Boolean);
      await rm(path, { force: true });
      return lines;
    },
  };
}

const installAt = async (c: Clone, version: string) =>
  installToolHooks(
    await openToolLog({
      cwd: c.r.root,
      tool: "widget",
      kind,
      root: null,
      gitOptions: { env: c.r.env },
    }),
    SPEC,
    { version },
  );

const commit = async (c: Clone, path: string, text: string, message: string) => {
  await writeFile(join(c.r.root, path), text);
  await c.git("add", path);
  return c.git("commit", "-q", "-m", message);
};

describe("a repository that runs its tools only through npx, end to end (?107, ?97)", () => {
  it("runs every registered step of a commit, a push and a merge at the pinned version", async () => {
    const c = await clone();
    await installAt(c, PIN);
    // Installing again keeps it working.
    expect((await installAt(c, PIN)).written).toEqual([]);

    await commit(c, "notes.md", "n\n", "docs: add notes");
    expect(await c.ran()).toEqual([`widget ${PIN} hooks run`, `widget ${PIN} hooks trailers`]);

    await c.git("push", "-q");
    expect(await c.ran()).toEqual([`widget ${PIN} verify --base`]);

    await c.git("checkout", "-q", "-b", "feature");
    await commit(c, "more.md", "m\n", "docs: add more");
    await c.ran();
    await c.git("checkout", "-q", "main");
    await c.git("merge", "-q", "--ff-only", "feature");
    expect(await c.ran()).toEqual([`widget ${PIN} list --since`]);

    // npx fetched the pinned version from the registry, and no other.
    expect(registry.requests).toContain("/@nikovirtala/widget");
    expect(registry.requests.filter((p) => p.endsWith(".tgz"))).not.toContain(
      "/@nikovirtala/widget/-/widget-1.2.4.tgz",
    );
  });

  it("merges index.md through the driver when a rebase would conflict on it", async () => {
    const c = await clone();
    await installAt(c, PIN);
    await c.git("checkout", "-q", "-b", "one");
    await commit(c, "log/index.md", "# Index\n- a\n- b\n", "docs: one");
    await c.git("checkout", "-q", "-b", "two", "main");
    await commit(c, "log/index.md", "# Index\n- a\n- c\n", "docs: two");
    await c.ran();

    await c.git("rebase", "one");
    expect(await readFile(join(c.r.root, "log/index.md"), "utf8")).toBe("# Index\n- a\n- b\n- c\n");
    expect((await c.git("status", "--porcelain")).stdout).toBe("");
    expect(await c.ran()).toEqual([`widget ${PIN} index --merge`]);
  });

  it("stops on index.md, as before, with a driver an older release wrote (no version)", async () => {
    const c = await clone();
    await installMergeDriver(c.r.git, { tool: "widget" });
    await c.git("checkout", "-q", "-b", "one");
    await commit(c, "log/index.md", "# Index\n- a\n- b\n", "docs: one");
    await c.git("checkout", "-q", "-b", "two", "main");
    await commit(c, "log/index.md", "# Index\n- a\n- c\n", "docs: two");
    const e = await c
      .git("rebase", "one")
      .catch((x: unknown) => x as { stderr: string; stdout: string });
    expect(`${e.stdout}${e.stderr}`).toContain("ark merge driver: 'widget' is not installed");
    expect((await c.git("status", "--porcelain")).stdout).toContain("UU log/index.md");
  });

  it("fails the commit with the not-installed message and npm's error when the pin isn't published", async () => {
    const c = await clone();
    await installAt(c, "9.9.9");
    const e = await commit(c, "notes.md", "n\n", "docs: add notes").catch(
      (x: unknown) => x as { stderr: string },
    );
    expect(e.stderr).toContain("'widget' is registered for pre-commit but not installed");
    expect(e.stderr).toMatch(/ETARGET/);
  });
});
