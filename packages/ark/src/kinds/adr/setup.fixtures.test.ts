import { createRequire } from "node:module";
import { join } from "node:path";
import { HARNESS_RUNTIMES, HARNESSES, type Harness } from "@nikovirtala/ledger";
import {
  changedPaths,
  gitOut,
  installToolStubs,
  repoFiles,
  runHook,
  runInstall,
  SETUP_FIXTURES,
  snapshotTree,
  type TempRepo,
  type ToolStubs,
} from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cliRepo, runAdr } from "./test-support/cli.js";
import { cliEnv } from "./test-support/decision-arbs.js";

/**
 * R11 (docs/03-setup-v1.md "Every other repository"): `adr init --setup`, run from this workspace's
 * build in repositories that are not ark. Each fixture in `SETUP_FIXTURES` (ledger's testing
 * entry; add one there, and this suite runs it) must install, run every hook it wrote, and carry
 * nothing of ark's records or of a tool the repository doesn't use; a second run changes nothing.
 */
const OWN_VERSION = (createRequire(import.meta.url)("../../../package.json") as { version: string })
  .version;

/** Names of ark's own records and of the tool this repository doesn't use (R11). */
const FORBIDDEN: readonly [string, RegExp][] = [
  ["ADR-0017", /ADR-0017/],
  ["03-setup", /03-setup/],
  ["the issues tool", /issues/i],
];

/** The git mode of each staged file: `100755` for an executable one. */
function stagedModes(root: string, env: NodeJS.ProcessEnv): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of gitOut(root, env, ["ls-files", "-s"]).split("\n")) {
    const m = /^(\d+) \S+ \d\t(.+)$/.exec(line);
    if (m !== null) out.set(m[2] as string, m[1] as string);
  }
  return out;
}

let stubs: ToolStubs;
const repos: TempRepo[] = [];
beforeAll(() => {
  stubs = installToolStubs();
});
afterAll(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

describe.each(SETUP_FIXTURES)("init --setup in $name", (fixture) => {
  let r: TempRepo;
  let env: NodeJS.ProcessEnv;
  let written: string[];
  let firstRun: ReturnType<typeof runAdr>;
  const harnesses: readonly Harness[] = fixture.harnesses ?? HARNESSES;
  const read = (path: string) => repoFiles(r.root).read(path);

  beforeAll(async () => {
    r = await cliRepo(fixture.files);
    repos.push(r);
    env = cliEnv(r);
    firstRun = runAdr(r, ["init", "--setup", "--no-commit", ...(fixture.initArgs ?? [])]);
    written = gitOut(r.root, env, ["diff", "--cached", "--name-only"]).split("\n").filter(Boolean);
  });

  it("writes the setup", () => {
    expect(firstRun.status, firstRun.stderr).toBe(0);
    expect(written).toContain(
      ".mcp.json".replace(
        ".mcp.json",
        harnesses[0] === "kiro" ? ".kiro/settings/mcp.json" : ".mcp.json",
      ),
    );
    expect(written).toContain("ark-setup.lock");
  });

  it("pins the version of the tool that ran, and no other tool", () => {
    for (const h of harnesses) {
      const file = h === "kiro" ? ".kiro/settings/mcp.json" : ".mcp.json";
      const servers = HARNESS_RUNTIMES[h].mcpServers(repoFiles(r.root));
      expect(
        servers.map((s) => s.name),
        file,
      ).toEqual(["adr"]);
      expect(servers[0]?.args).toEqual(["-y", `@nikovirtala/adr@${OWN_VERSION}`, "mcp"]);
    }
  });

  if (fixture.prepare !== undefined) {
    it("leaves the prepare script as the repository has it", () => {
      const pkg = JSON.parse(read("package.json") ?? "{}") as { scripts?: { prepare?: string } };
      expect(pkg.scripts?.prepare ?? null).toBe(fixture.prepare);
    });
  }

  if (fixture.noPackageJson === true) {
    it("creates no package.json for a prepare script", () => {
      expect(read("package.json")).toBeNull();
      expect(firstRun.stderr + firstRun.stdout).toContain("no package.json");
    });
  }

  if (fixture.initArgs?.includes("--prepare") === true && typeof fixture.prepare === "string") {
    it("reports the existing prepare script it kept", () => {
      expect(firstRun.stderr + firstRun.stdout).toContain("scripts.prepare");
    });
  }

  it.each(fixture.install)("installs with %s", (manager) => {
    const run = runInstall(r.root, manager, env);
    // A manager that can't start fails the test, here as in CI, which has both: the test exists to
    // prove the install succeeds, so a missing npm or pnpm must never read as a pass. A local run
    // without one of them fails too.
    expect(run.error, `${manager} could not run: ${run.error}`).toBeNull();
    expect(run.status, `${manager} install failed:\n${run.output}`).toBe(0);
  });

  describe.each(harnesses)("%s hooks", (harness) => {
    const runtime = HARNESS_RUNTIMES[harness];
    const hooks = () => runtime.configuredHooks(repoFiles(r.root));

    it("runs every configured hook with exit 0, as the harness runs it", () => {
      expect(hooks().length).toBeGreaterThan(0);
      for (const hook of hooks()) {
        if (hook.kind === "session-start") {
          const run = runHook({
            runtime,
            root: r.root,
            hook,
            scenario: { kind: "session-start" },
            stubs,
          });
          expect(run.result.status, `${hook.command}: ${run.result.stderr}`).toBe(0);
        } else if (hook.kind === "before-edit") {
          for (const tool of runtime.editTools) {
            const scenario = { kind: "edit", tool, path: join(r.root, "src/app.ts") } as const;
            const run = runHook({ runtime, root: r.root, hook, scenario, stubs });
            expect(run.result.status, `${tool}: ${run.result.stderr}`).toBe(0);
          }
        } else {
          // A protect hook blocks a log edit, and lets any other through.
          const scenario = (path: string) =>
            ({
              kind: "edit",
              tool: runtime.editTools[0] as string,
              path: join(r.root, path),
            }) as const;
          const blocked = runHook({
            runtime,
            root: r.root,
            hook,
            scenario: scenario("docs/adr/index.md"),
            stubs,
          });
          expect(runtime.blocked(blocked.result).blocked).toBe(true);
          const open = runHook({
            runtime,
            root: r.root,
            hook,
            scenario: scenario("src/app.ts"),
            stubs,
          });
          expect(open.result.status, open.result.stderr).toBe(0);
        }
      }
    });

    it("calls only the tool the repository uses", () => {
      const calls = stubs.calls().filter((c) => !c.startsWith("adr "));
      expect(calls).toEqual([]);
    });
  });

  it("writes hook scripts as 100755, in the index and on disk (R12)", () => {
    const modes = stagedModes(r.root, env);
    const scripts = written.filter((p) => p.endsWith(".sh"));
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) {
      expect(modes.get(s), s).toBe("100755");
      expect(snapshotTree(r.root).get(s)?.executable, s).toBe(true);
    }
  });

  it.each(FORBIDDEN)("writes nothing that names %s", (_what, pattern) => {
    for (const path of written) {
      // A generated file that can't be read is a failure, not an empty file that matches nothing.
      const text = read(path);
      expect(text, `${path} was written but can't be read`).not.toBeNull();
      expect(text, path).not.toMatch(pattern);
    }
  });

  it("changes nothing on a second run (R3)", () => {
    const before = snapshotTree(r.root);
    const tree = gitOut(r.root, env, ["write-tree"]);
    const again = runAdr(r, ["init", "--setup", "--no-commit", ...(fixture.initArgs ?? [])]);
    expect(again.status, again.stderr).toBe(0);
    expect(changedPaths(before, snapshotTree(r.root))).toEqual([]);
    expect(gitOut(r.root, env, ["write-tree"])).toBe(tree);
  });
});
