import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { installHooks, installMergeDriver } from "@nikovirtala/ledger";
import { createTempRepo, legacyInstallHooks, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  ARK_VERSION,
  ark,
  type DualRepo,
  dualRepo,
  linkAdrBin,
  runAdr,
  runGit,
  runIssues,
} from "../test-support/ark-suite.js";

// `ark hooks install`, `uninstall` and `print` (?149; ARK-41, ARK-42, ARK-45): one `ark`
// registration in the clone's hook shims, and the merge driver of each log that commits its index.

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
const COMMITTED = '[log]\nindex = "committed"\n';
async function dual(o: Parameters<typeof dualRepo>[0] = {}): Promise<DualRepo> {
  const d = await dualRepo(o);
  repos.push(d.repo);
  return d;
}
const SHIMS = ["pre-commit", "commit-msg", "pre-push", "post-merge"].map((h) => `.git/hooks/${h}`);
const HOOKS_LINE = "ark hooks: pre-commit, commit-msg, pre-push, post-merge";
const config = async (r: TempRepo, key: string): Promise<string | null> => {
  const out = await r.git.run(["config", "--local", "--get", key], { okCodes: [0, 1] });
  return out.code === 0 ? Buffer.from(out.stdout).toString("utf8").trimEnd() : null;
};
const shim = (r: TempRepo, hook: string) => readFile(join(r.git.gitDir, "hooks", hook), "utf8");
const registered = async (r: TempRepo): Promise<string[]> => {
  const out: string[] = [];
  for (const hook of ["pre-commit", "commit-msg", "pre-push", "post-merge"]) {
    const text = await shim(r, hook).catch(() => "");
    for (const m of text.matchAll(/^# ark-register(?:-nopath)?: \{"tool":"([^"]+)"/gm)) {
      out.push(`${hook}:${m[1]}`);
    }
  }
  return out;
};

describe("ark hooks install", { timeout: 120_000 }, () => {
  it("registers ark in four shims and both merge drivers, and a second install changes nothing", async () => {
    const d = await dual({ adr: COMMITTED, issues: COMMITTED });
    const first = await ark(d.repo, ["hooks", "install"]);
    expect(first).toEqual({
      code: 0,
      stdout: `${[
        ...SHIMS.map((s) => `wrote ${s}`),
        "installed merge driver adr-index",
        "installed merge driver issues-index",
        HOOKS_LINE,
      ].join("\n")}\n`,
      stderr: "",
    });
    expect(await registered(d.repo)).toEqual([
      "pre-commit:ark",
      "commit-msg:ark",
      "pre-push:ark",
      "post-merge:ark",
    ]);
    expect(await shim(d.repo, "pre-push")).toContain(
      `# ark-register-nopath: {"tool":"ark","argv":["verify","--base","@{upstream}","--ref","HEAD","--fetch-sources"],"version":"${ARK_VERSION}"}\n`,
    );
    for (const kind of ["adr", "issues"]) {
      const driver = await config(d.repo, `merge.${kind}-index.driver`);
      expect(driver).toContain(`ark_run ark ${kind} index --merge -- %O %A %B %L %P %S %X %Y\n`);
      expect(driver).toContain(`      ark) pin=${ARK_VERSION} ;;\n`);
      expect(driver).toContain('npx -y -p "@nikovirtala/$tool@$pin"');
      expect(driver).toContain('[ "$tool" != ark ] && command -v "$tool"');
      expect(await config(d.repo, `merge.${kind}-index.name`)).toBe(
        `ark ${kind} index merge driver`,
      );
    }
    // A second install: every shim and both drivers as they were.
    const again = await ark(d.repo, ["hooks", "install"]);
    expect(again).toEqual({
      code: 0,
      stdout: `${[
        ...SHIMS.map((s) => `unchanged ${s}`),
        "unchanged merge driver adr-index",
        "unchanged merge driver issues-index",
        HOOKS_LINE,
      ].join("\n")}\n`,
      stderr: "",
    });
    const json = JSON.parse((await ark(d.repo, ["hooks", "install", "--json"])).stdout);
    expect(json).toEqual({
      format: "ark-hooks/v1",
      action: "install",
      written: [],
      unchanged: SHIMS,
      registrations: [
        { hook: "pre-commit", argv: ["hooks", "run", "pre-commit"] },
        { hook: "commit-msg", argv: ["hooks", "trailers", "{args}"] },
        {
          hook: "pre-push",
          argv: ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
        },
        { hook: "post-merge", argv: ["list", "--since", "ORIG_HEAD"] },
      ],
      mergeDrivers: [
        { name: "adr-index", action: "unchanged" },
        { name: "issues-index", action: "unchanged" },
      ],
      snippet: null,
    });
  });

  it("writes a driver only for the logs that commit their index", async () => {
    const d = await dual({ adr: COMMITTED });
    const out = await ark(d.repo, ["hooks", "install"]);
    expect(out.stdout).toContain("installed merge driver adr-index\n");
    expect(out.stdout).not.toContain("issues-index");
    expect(await config(d.repo, "merge.issues-index.driver")).toBeNull();
    const none = await dual();
    expect((await ark(none.repo, ["hooks", "install"])).stdout).not.toContain("merge driver");
  });

  it("pins the version that [setup.pins] names, else the one an MCP config names, else its own", async () => {
    const pinned = await dual({
      adr: `${COMMITTED}\n[setup.pins]\nark = "0.3.0"\n`,
      issues: COMMITTED,
    });
    await ark(pinned.repo, ["hooks", "install"]);
    expect(await shim(pinned.repo, "pre-commit")).toContain('"version":"0.3.0"');
    expect(await config(pinned.repo, "merge.adr-index.driver")).toContain("ark) pin=0.3.0 ;;");
    expect(await config(pinned.repo, "merge.issues-index.driver")).toContain("ark) pin=0.3.0 ;;");

    const viaMcp = await dual({ adr: COMMITTED });
    await viaMcp.repo.write(
      ".kiro/settings/mcp.json",
      JSON.stringify({ mcpServers: { ark: { args: ["-y", "@nikovirtala/ark@0.4.0", "mcp"] } } }),
    );
    await ark(viaMcp.repo, ["hooks", "install"]);
    expect(await shim(viaMcp.repo, "pre-commit")).toContain('"version":"0.4.0"');

    const own = await dual();
    await ark(own.repo, ["hooks", "install"]);
    expect(await shim(own.repo, "pre-commit")).toContain(`"version":"${ARK_VERSION}"`);
  });

  // The worked example "A clone that has the old hooks" (docs/design/ark-move.md).
  it("moves a clone with adr, issues and commitlint registered, and the two old drivers", async () => {
    const d = await dual({ adr: COMMITTED, issues: COMMITTED });
    const hooks = join(d.repo.git.gitDir, "hooks");
    const every = {
      "pre-commit": ["hooks", "run", "pre-commit"],
      "commit-msg": ["hooks", "trailers", "{args}"],
      "pre-push": ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
      "post-merge": ["list", "--since", "ORIG_HEAD"],
    } as const;
    await legacyInstallHooks(hooks, { tool: "adr", commands: every, version: "0.12.0" });
    await legacyInstallHooks(hooks, { tool: "issues", commands: every, version: "0.12.0" });
    await installHooks(d.repo.git, { tool: "commitlint", commands: { "commit-msg": ["{args}"] } });
    for (const tool of ["adr", "issues"]) {
      await installMergeDriver(d.repo.git, { tool, version: "0.12.0" });
      expect(await config(d.repo, `merge.${tool}-index.driver`)).toContain(
        `ark_run ${tool} index --merge --`,
      );
    }
    expect(await registered(d.repo)).toContain("commit-msg:adr");

    const moved = await ark(d.repo, ["hooks", "install"]);
    expect(moved.code).toBe(0);
    expect(moved.stdout).not.toContain("installed merge driver");
    expect(moved.stdout).toContain("updated merge driver adr-index");
    expect(moved.stdout).toContain("updated merge driver issues-index");
    // ark and commitlint, and nothing of adr and issues.
    expect(await registered(d.repo)).toEqual([
      "pre-commit:ark",
      "commit-msg:ark",
      "commit-msg:commitlint",
      "pre-push:ark",
      "post-merge:ark",
    ]);
    expect(await shim(d.repo, "commit-msg")).toContain(
      '# ark-register: {"tool":"commitlint","argv":["{args}"]}',
    );
    for (const kind of ["adr", "issues"]) {
      const driver = await config(d.repo, `merge.${kind}-index.driver`);
      expect(driver).toContain(`ark_run ark ${kind} index --merge --`);
      expect(driver).not.toContain(`ark_run ${kind} `);
      expect(driver).toContain("ark) pin=0.12.0 ;;");
      expect(driver).toContain('npx -y -p "@nikovirtala/$tool@$pin"');
    }
    // Starting a second session changes nothing.
    const texts = await Promise.all(["pre-commit", "commit-msg"].map((h) => shim(d.repo, h)));
    const again = JSON.parse((await ark(d.repo, ["hooks", "install", "--json"])).stdout);
    expect(again.written).toEqual([]);
    expect(again.mergeDrivers.map((m: { action: string }) => m.action)).toEqual([
      "unchanged",
      "unchanged",
    ]);
    expect(await Promise.all(["pre-commit", "commit-msg"].map((h) => shim(d.repo, h)))).toEqual(
      texts,
    );
  });

  it("leaves a merge driver that isn't ark's alone, with a note", async () => {
    const d = await dual({ adr: COMMITTED, issues: COMMITTED });
    await d.repo.git.run(["config", "--local", "merge.adr-index.driver", "mine %A"]);
    const out = await ark(d.repo, ["hooks", "install"]);
    expect(out.code).toBe(0);
    expect(out.stdout).toContain("foreign merge driver adr-index");
    expect(out.stdout).toContain("installed merge driver issues-index");
    expect(out.stderr).toBe(
      "ark: warning: merge driver adr-index is set in this clone's git config and wasn't written by ark; left it alone, so ark's index.md conflicts as before (remove merge.adr-index.* and run ark hooks install to use ark's)\n",
    );
    expect(await config(d.repo, "merge.adr-index.driver")).toBe("mine %A");
  });
});

describe("ark hooks install refuses", { timeout: 120_000 }, () => {
  it("--root and --ref, naming where a log kept elsewhere goes, and writes nothing", async () => {
    const d = await dual();
    const root = await ark(d.repo, ["hooks", "install", "--root", "docs/adr"]);
    expect(root.code).toBe(2);
    expect(root.stderr).toMatch(/^ark: error: ark hooks does not take --root: /);
    const ref = await ark(d.repo, ["hooks", "install", "--ref", "HEAD"]);
    expect(ref).toEqual({
      code: 2,
      stdout: "",
      stderr: "ark: error: hooks does not take --ref; it works on the work tree\n",
    });
    expect(existsSync(join(d.repo.git.gitDir, "hooks/pre-commit"))).toBe(false);
  });

  it("a repository with no log, naming the commands that start one", async () => {
    const repo = await createTempRepo({ files: { "README.md": "x\n" } });
    repos.push(repo);
    for (const action of ["install", "uninstall", "print"]) {
      const r = await ark(repo, [
        "hooks",
        action,
        ...(action === "print" ? ["--manager", "husky"] : []),
      ]);
      expect(r).toEqual({
        code: 2,
        stdout: "",
        stderr:
          "ark: error: this repository has no adr or issues log; start one with ark adr init and ark issues init\n",
      });
    }
  });

  it("core.hooksPath, and a hook file that isn't ark's, writing the rest and the drivers", async () => {
    const d = await dual({ adr: COMMITTED });
    await d.repo.git.run(["config", "core.hooksPath", ".githooks"]);
    const managed = await ark(d.repo, ["hooks", "install"]);
    expect(managed).toEqual({
      code: 2,
      stdout: "",
      stderr:
        "ark: error: core.hooksPath is set, so another tool manages git hooks; add the commands from 'ark hooks print --manager lefthook|husky|pre-commit' to it\n",
    });
    // The merge driver is in the clone's config, whatever manages the hooks.
    expect(await config(d.repo, "merge.adr-index.driver")).toContain("ark_run ark adr");
    await d.repo.git.run(["config", "--unset", "core.hooksPath"]);

    const foreign = join(d.repo.git.gitDir, "hooks", "pre-commit");
    await writeFile(foreign, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const out = await ark(d.repo, ["hooks", "install"]);
    expect(out.code).toBe(2);
    expect(out.stderr).toContain(
      `${foreign} exists and isn't an ark hook; add 'ark hooks run pre-commit' to it, or move it away and run ark hooks install again`,
    );
    expect(await readFile(foreign, "utf8")).toBe("#!/bin/sh\nexit 0\n");
    expect(existsSync(join(d.repo.git.gitDir, "hooks/commit-msg"))).toBe(true);
  });

  it("a misplaced or unknown argument", async () => {
    const d = await dual();
    const usage =
      "usage: ark hooks install | uninstall | print --manager lefthook|husky|pre-commit | run pre-commit | trailers <message-file>";
    expect((await ark(d.repo, ["hooks", "install", "--manager", "husky"])).stderr).toBe(
      `ark: error: --manager goes with hooks print only; ${usage}\n`,
    );
    expect((await ark(d.repo, ["hooks", "install", "extra"])).stderr).toBe(
      `ark: error: unexpected argument "extra"; ${usage}\n`,
    );
    expect((await ark(d.repo, ["hooks", "print"])).stderr).toBe(
      "ark: error: hooks print needs --manager lefthook, husky or pre-commit\n",
    );
    expect((await ark(d.repo, ["hooks", "print", "--manager", "x"])).stderr).toBe(
      'ark: error: unknown hook manager "x"; use lefthook, husky or pre-commit\n',
    );
    expect(existsSync(join(d.repo.git.gitDir, "hooks/pre-commit"))).toBe(false);
  });
});

describe("ark hooks uninstall", { timeout: 120_000 }, () => {
  it("removes ark, adr's and issues' old registrations and ark's drivers, keeping commitlint and a foreign driver", async () => {
    const d = await dual({ adr: COMMITTED, issues: COMMITTED });
    const hooks = join(d.repo.git.gitDir, "hooks");
    await legacyInstallHooks(hooks, {
      tool: "adr",
      commands: { "pre-commit": ["hooks", "run", "pre-commit"] },
      version: "0.12.0",
    });
    await installHooks(d.repo.git, { tool: "commitlint", commands: { "commit-msg": ["{args}"] } });
    await ark(d.repo, ["hooks", "install"]);
    await legacyInstallHooks(hooks, {
      tool: "issues",
      commands: { "pre-commit": ["hooks", "run", "pre-commit"] },
    });
    await d.repo.git.run(["config", "--local", "merge.adr-index.driver", "mine %A"]);
    await d.repo.git.run(["config", "--local", "--unset", "merge.adr-index.name"]);
    expect(await registered(d.repo)).toContain("pre-commit:issues");

    const out = await ark(d.repo, ["hooks", "uninstall"]);
    expect(out.code).toBe(0);
    // The 0.12.0 install of issues rewrote commit-msg without ark, as it does (its parser doesn't
    // see ark's line), so that shim has nothing of ark's left to remove.
    expect(out.stdout).toBe(
      `${[
        ...SHIMS.filter((s) => !s.endsWith("commit-msg")).map((s) => `removed ark from ${s}`),
        "removed merge driver issues-index",
      ].join("\n")}\n`,
    );
    expect(out.stderr).toContain("merge driver adr-index is set in this clone's git config");
    expect(await registered(d.repo)).toEqual(["commit-msg:commitlint"]);
    expect(existsSync(join(hooks, "pre-commit"))).toBe(false);
    expect(await config(d.repo, "merge.adr-index.driver")).toBe("mine %A");
    expect(await config(d.repo, "merge.issues-index.driver")).toBeNull();
    expect(JSON.parse((await ark(d.repo, ["hooks", "uninstall", "--json"])).stdout)).toMatchObject({
      format: "ark-hooks/v1",
      action: "uninstall",
      written: [],
    });
    expect((await ark(d.repo, ["hooks", "uninstall"])).stdout).toBe(
      "ark hooks were not installed\n",
    );
  });
});

describe("ark hooks print", { timeout: 120_000 }, () => {
  it.each([
    ["lefthook", "      run: npx --no-install ark hooks run pre-commit\n"],
    ["husky", '# .husky/commit-msg\nark hooks trailers "$@"\n'],
    ["pre-commit", "        entry: npx --no-install ark hooks run pre-commit\n"],
  ] as const)(
    "prints the %s snippet with ark's four commands and writes nothing",
    async (manager, line) => {
      const d = await dual();
      const out = await ark(d.repo, ["hooks", "print", "--manager", manager]);
      expect(out.code).toBe(0);
      expect(out.stderr).toBe("");
      expect(out.stdout).toContain(line);
      expect(out.stdout).toContain("ark list --since ORIG_HEAD");
      expect(out.stdout).toContain("ark verify --base");
      expect(out.stdout).not.toMatch(/\b(adr|issues)\b/);
      expect(
        JSON.parse((await ark(d.repo, ["hooks", "print", "--manager", manager, "--json"])).stdout),
      ).toMatchObject({ format: "ark-hooks/v1", action: "print", snippet: out.stdout });
      expect(existsSync(join(d.repo.git.gitDir, "hooks/pre-commit"))).toBe(false);
    },
  );
});

// `adr hooks …` and `issues hooks …` are the same, with a note (design, "Suite commands").
describe("adr hooks and issues hooks install, uninstall and print", { timeout: 120_000 }, () => {
  it.each(["adr", "issues"] as const)(
    "%s hooks install registers ark for both logs and both drivers, with a note",
    async (kind) => {
      const d = await dual({ adr: COMMITTED, issues: COMMITTED });
      await linkAdrBin(d.repo.root);
      const viaKind = kind === "adr" ? runAdr : runIssues;
      const out = viaKind(d.repo, ["hooks", "install"]);
      expect(out.status, out.stderr).toBe(0);
      expect(out.stdout).toBe(
        `${[
          ...SHIMS.map((s) => `wrote ${s}`),
          "installed merge driver adr-index",
          "installed merge driver issues-index",
          HOOKS_LINE,
        ].join("\n")}\n`,
      );
      expect(out.stderr).toBe(
        `${kind}: warning: registered ark's hooks and merge drivers for every log, as ark hooks install does\n`,
      );
      expect(await registered(d.repo)).toEqual([
        "pre-commit:ark",
        "commit-msg:ark",
        "pre-push:ark",
        "post-merge:ark",
      ]);
      // ark hooks install finds nothing left to do.
      expect(
        JSON.parse((await ark(d.repo, ["hooks", "install", "--json"])).stdout).written,
      ).toEqual([]);
      const removed = viaKind(d.repo, ["hooks", "uninstall"]);
      expect(removed.stdout).toContain("removed merge driver adr-index\n");
      expect(removed.stdout).toContain("removed merge driver issues-index\n");
      expect(removed.stderr).toBe(
        `${kind}: warning: removed ark's hooks and merge drivers for every log, as ark hooks uninstall does\n`,
      );
      expect(await registered(d.repo)).toEqual([]);
    },
  );

  it("`ark adr hooks install` and `ark issues hooks print` are the same, with the same note", async () => {
    const d = await dual({ adr: COMMITTED });
    const install = await ark(d.repo, ["adr", "hooks", "install"]);
    expect(install.code).toBe(0);
    expect(install.stdout).toContain("installed merge driver adr-index");
    expect(install.stderr).toBe(
      "adr: warning: registered ark's hooks and merge drivers for every log, as ark hooks install does\n",
    );
    const print = await ark(d.repo, ["issues", "hooks", "print", "--manager", "husky"]);
    expect(print.stdout).toBe((await ark(d.repo, ["hooks", "print", "--manager", "husky"])).stdout);
    expect(print.stderr).toBe(
      "issues: warning: printed ark's hooks for every log, as ark hooks print does\n",
    );
  });

  it("prints the kind's own --json document, with ark's registrations and the kind's driver", async () => {
    const d = await dual({ adr: COMMITTED, issues: COMMITTED });
    const adr = JSON.parse((await ark(d.repo, ["adr", "hooks", "install", "--json"])).stdout);
    expect(adr).toMatchObject({
      format: "adr-hooks/v1",
      action: "install",
      written: SHIMS,
      mergeDriver: { name: "adr-index", action: "installed" },
      snippet: null,
      trailers: [],
    });
    expect(adr.registrations).toHaveLength(4);
    const issues = JSON.parse((await ark(d.repo, ["issues", "hooks", "install", "--json"])).stdout);
    expect(issues).toMatchObject({
      format: "issues-hooks/v1",
      unchanged: SHIMS,
      mergeDriver: { name: "issues-index", action: "unchanged" },
      notes: [],
    });
  });

  it("keeps hooks run and trailers to the kind's own log (ARK-38)", async () => {
    const d = await dual();
    const viaAdr = runAdr(d.repo, ["hooks", "run", "pre-commit", "--json"]);
    expect(viaAdr.status).toBe(0);
    expect(JSON.parse(viaAdr.stdout).format).toBe("ledger-findings/v1");
    expect(viaAdr.stderr).not.toContain("every log");
  });

  it("installs for the kind that was named in a repository where it has no log yet", async () => {
    const repo = await createTempRepo({ files: { "README.md": "x\n" } });
    repos.push(repo);
    const out = runAdr(repo, ["hooks", "install"]);
    expect(out.status, out.stderr).toBe(0);
    expect(await registered(repo)).toEqual([
      "pre-commit:ark",
      "commit-msg:ark",
      "pre-push:ark",
      "post-merge:ark",
    ]);
    expect(runGit(repo, ["status", "--porcelain"]).stdout).toBe("");
  });
});
