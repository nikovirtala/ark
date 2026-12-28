import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type LocalRegistry, localRegistry, packPackage } from "../testing/local-registry.js";
import { createTempRepo, type TempRepo } from "../testing/temp-repo.js";

/**
 * The release's dist-tag (`scripts/release-next.mjs`, ADR-0029, ?129). The workflow's pack job
 * makes the publish plan with `release-next.mjs plan`, and `changesets/action/pack` runs
 * `changeset pack --from-publish-plan <plan> --out-dir <dir>` on it. Its publish job runs
 * `release-next.mjs guard <dir>`, and `changesets/action/publish` runs
 * `changeset publish --from-pack-dir <dir>` (changesets/action v2.2.0, src/pack/index.ts and
 * src/run.ts). Each test runs these commands in that order, on a small workspace, against a
 * registry on this machine.
 */
const run = promisify(execFile);
const SCRIPT = new URL("../../../../scripts/release-next.mjs", import.meta.url);
const release = (await import(SCRIPT.href)) as {
  TAG: string;
  planProblems(document: unknown): string[];
};
const CLI = createRequire(SCRIPT).resolve("@changesets/cli/bin.js");

interface Result {
  readonly code: number;
  readonly output: string;
}

async function node(args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<Result> {
  try {
    const { stdout, stderr } = await run(process.execPath, args, { cwd, env });
    return { code: 0, output: stdout + stderr };
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string };
    return { code: err.code ?? 1, output: (err.stdout ?? "") + (err.stderr ?? "") };
  }
}

let scratch: string;
beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "release-next-"));
});
afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

/** A registry that holds each of `published` at its version, on `latest`. */
async function registryWith(published: Record<string, string>): Promise<LocalRegistry> {
  return localRegistry(
    await Promise.all(
      Object.entries(published).map(async ([name, version]) =>
        packPackage({
          dir: await mkdtemp(join(scratch, "pkg-")),
          name,
          version,
          files: { "index.js": "" },
        }),
      ),
    ),
  );
}

/**
 * A pnpm workspace (the workflow's package manager) with `packages` at the given versions, whose
 * commands reach only `registry`.
 */
async function workspace(registry: LocalRegistry, packages: Record<string, string>) {
  const host = registry.url.replace("http://", "");
  const repo: TempRepo = await createTempRepo({
    files: {
      "package.json": `${JSON.stringify({ name: "fixture", private: true })}\n`,
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      ".npmrc": `registry=${registry.url}/\n//${host}/:_authToken=test\n`,
      ".changeset/config.json": `${JSON.stringify({ access: "public", commit: false, baseBranch: "main" })}\n`,
      ...Object.fromEntries(
        Object.entries(packages).flatMap(([name, version]) => {
          const dir = `packages/${name.split("/")[1]}`;
          return [
            [`${dir}/package.json`, `${JSON.stringify({ name, version, license: "MIT" })}\n`],
            [`${dir}/index.js`, `export const version = "${version}";\n`],
          ];
        }),
      ),
    },
  });
  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(Object.entries(repo.env).filter(([, v]) => v !== undefined)),
    PATH: process.env.PATH,
    HOME: scratch,
    npm_config_registry: `${registry.url}/`,
    npm_config_update_notifier: "false",
  };
  const out = await mkdtemp(join(scratch, "out-"));
  const plan = join(out, "plan", "publish-plan.json");
  const packDir = join(out, "pack");
  return {
    repo,
    plan,
    packDir,
    /** The pack job: the plan with the tag, which `changeset pack` reads. */
    makePlan: () => node([SCRIPT.pathname, "plan", plan], repo.root, env),
    /** The plan as `changeset publish-plan` writes it, which is what select-mode makes. */
    makeUntaggedPlan: () => node([CLI, "publish-plan", "--output", plan], repo.root, env),
    pack: () =>
      node([CLI, "pack", "--from-publish-plan", plan, "--out-dir", packDir], repo.root, env),
    /** The publish job's check, before the publish. */
    guard: () => node([SCRIPT.pathname, "guard", packDir], repo.root, env),
    publish: () => node([CLI, "publish", "--from-pack-dir", packDir], repo.root, env),
  };
}

describe("scripts/release-next.mjs against a registry", () => {
  it("publishes a new version of a published package, and a new package, to next", async () => {
    const registry = await registryWith({ "@fixture/existing": "1.0.0" });
    const ws = await workspace(registry, {
      "@fixture/existing": "1.1.0",
      "@fixture/fresh": "0.1.0",
    });
    try {
      for (const step of [ws.makePlan, ws.pack, ws.guard]) {
        const r = await step();
        expect(r.code, r.output).toBe(0);
      }
      expect(registry.writes, "nothing is published before the publish").toEqual([]);
      const r = await ws.publish();
      expect(r.code, r.output).toBe(0);
      // The two publish at the same time, so their order isn't fixed.
      expect([...registry.writes].sort()).toEqual([
        "PUT /@fixture/existing",
        "PUT /@fixture/fresh",
      ]);
      expect(registry.distTags("@fixture/existing")).toEqual({ latest: "1.0.0", next: "1.1.0" });
      expect(registry.versions("@fixture/existing")).toEqual(["1.0.0", "1.1.0"]);
      expect(registry.distTags("@fixture/fresh")).toEqual({ next: "0.1.0" });
    } finally {
      await ws.repo.dispose();
      await registry.close();
    }
  }, 120_000);

  it("stops at the guard, with nothing published, when the plan has no tag", async () => {
    const registry = await registryWith({ "@fixture/existing": "1.0.0" });
    const ws = await workspace(registry, {
      "@fixture/existing": "1.1.0",
      "@fixture/fresh": "0.1.0",
    });
    try {
      for (const step of [ws.makeUntaggedPlan, ws.pack]) {
        const r = await step();
        expect(r.code, r.output).toBe(0);
      }
      const guarded = await ws.guard();
      expect(guarded.code).toBe(1);
      expect(guarded.output).toContain(
        '@fixture/existing@1.1.0 would publish to "latest", not "next"',
      );
      expect(guarded.output).toContain(
        '@fixture/fresh@0.1.0 would publish to "latest", not "next"',
      );
      expect(registry.writes).toEqual([]);
      expect(registry.distTags("@fixture/existing")).toEqual({ latest: "1.0.0" });
      expect(registry.distTags("@fixture/fresh")).toBeUndefined();

      // What the guard prevents: the same pack folder, published, moves latest.
      const unguarded = await ws.publish();
      expect(unguarded.code, unguarded.output).toBe(0);
      expect(registry.distTags("@fixture/existing")).toEqual({ latest: "1.1.0" });
    } finally {
      await ws.repo.dispose();
      await registry.close();
    }
  }, 120_000);

  it("stops at the guard when a package's tag is changed after the plan is made", async () => {
    const registry = await registryWith({ "@fixture/existing": "1.0.0" });
    const ws = await workspace(registry, {
      "@fixture/existing": "1.1.0",
      "@fixture/fresh": "0.1.0",
    });
    try {
      for (const step of [ws.makePlan, ws.pack]) {
        const r = await step();
        expect(r.code, r.output).toBe(0);
      }
      const file = join(ws.packDir, "publish-plan.json");
      const text = await readFile(file, "utf8");
      // One entry back on latest.
      await writeFile(file, text.replace('"tag": "next"', '"tag": "latest"'));
      const guarded = await ws.guard();
      expect(guarded.code).toBe(1);
      expect(guarded.output).toContain('would publish to "latest", not "next"');
      expect(registry.writes).toEqual([]);
    } finally {
      await ws.repo.dispose();
      await registry.close();
    }
  }, 120_000);

  it("does nothing, and exits 0, when every version is already published", async () => {
    const registry = await registryWith({ "@fixture/existing": "1.0.0" });
    const ws = await workspace(registry, { "@fixture/existing": "1.0.0" });
    try {
      for (const step of [ws.makePlan, ws.pack, ws.guard, ws.publish]) {
        const r = await step();
        expect(r.code, r.output).toBe(0);
      }
      expect(JSON.parse(await readFile(ws.plan, "utf8"))).toEqual({ version: 1, plan: [] });
      expect(registry.writes).toEqual([]);
      expect(registry.distTags("@fixture/existing")).toEqual({ latest: "1.0.0" });
    } finally {
      await ws.repo.dispose();
      await registry.close();
    }
  }, 120_000);

  it("fails closed on a plan it can't read", async () => {
    const dir = await mkdtemp(join(scratch, "plan-"));
    const guard = (path: string) => node([SCRIPT.pathname, "guard", path], dir, process.env);
    expect((await guard(join(dir, "missing"))).code).toBe(1);
    await writeFile(join(dir, "publish-plan.json"), "not json");
    expect((await guard(dir)).code).toBe(1);
    await writeFile(join(dir, "publish-plan.json"), JSON.stringify({ version: 2, plan: [] }));
    expect((await guard(dir)).code).toBe(1);
  });
});

describe("scripts/release-next.mjs planProblems", () => {
  const entry = (kind: string, tag?: string) => ({ kind, name: "p", version: "1.0.0", tag });

  it("accepts an empty plan and entries on next", () => {
    expect(release.TAG).toBe("next");
    expect(release.planProblems({ version: 1, plan: [] })).toEqual([]);
    expect(
      release.planProblems({
        version: 1,
        plan: [[entry("publish", "next")], [entry("publish", "next"), entry("tag-only")]],
      }),
    ).toEqual([]);
  });

  it("names every entry that isn't on next, in any chunk", () => {
    const problems = release.planProblems({
      version: 1,
      plan: [[entry("publish", "next")], [entry("publish", "latest"), entry("publish")]],
    });
    expect(problems).toEqual([
      'p@1.0.0 would publish to "latest", not "next"',
      'p@1.0.0 would publish to "undefined", not "next"',
    ]);
  });

  it("rejects a kind or a shape it doesn't know", () => {
    expect(release.planProblems({ version: 1, plan: [[entry("stage", "next")]] })).toHaveLength(1);
    expect(release.planProblems({ version: 1, plan: [entry("publish", "next")] })).toHaveLength(1);
    expect(release.planProblems({ version: 2, plan: [] })).toHaveLength(1);
    expect(release.planProblems(null)).toHaveLength(1);
  });
});

describe(".github/workflows/release.yml", () => {
  interface Step {
    name?: string;
    uses?: string;
    run?: string;
    id?: string;
    "continue-on-error"?: unknown;
    with?: Record<string, string>;
  }
  interface Job {
    permissions?: Record<string, string>;
    steps: Step[];
  }
  const workflow = parse(
    readFileSync(new URL("../../../../.github/workflows/release.yml", import.meta.url), "utf8"),
  ) as { jobs: Record<string, Job> };
  const expr = (e: string) => ["$", "{{ ", e, " }}"].join("");
  const index = (job: string, match: (s: Step) => boolean) =>
    workflow.jobs[job]?.steps.findIndex(match) ?? -1;

  it("makes the plan the test runs, and packs from it", () => {
    const plan = index("pack", (s) =>
      /^node scripts\/release-next\.mjs plan "\$RUNNER_TEMP\//.test(s.run ?? ""),
    );
    const upload = index("pack", (s) => s.uses?.startsWith("actions/upload-artifact@") ?? false);
    const pack = index("pack", (s) => s.uses?.startsWith("changesets/action/pack@") ?? false);
    expect(plan).toBeGreaterThan(-1);
    expect(upload).toBeGreaterThan(plan);
    expect(pack).toBeGreaterThan(upload);
    const uploadStep = workflow.jobs.pack?.steps[upload];
    const packStep = workflow.jobs.pack?.steps[pack];
    expect(packStep?.with?.["publish-plan-artifact-id"]).toBe(
      expr(`steps.${uploadStep?.id}.outputs.artifact-id`),
    );
  });

  it("checks the plan it publishes, right before the publish", () => {
    const publish = index(
      "publish",
      (s) => s.uses?.startsWith("changesets/action/publish@") ?? false,
    );
    const guard = index("publish", (s) =>
      /^node scripts\/release-next\.mjs guard /.test(s.run ?? ""),
    );
    expect(publish).toBeGreaterThan(-1);
    expect(guard).toBe(publish - 1);
    const download = workflow.jobs.publish?.steps[guard - 1];
    expect(download?.uses).toMatch(/^actions\/download-artifact@/);
    expect(download?.with?.["artifact-ids"]).toBe(expr("needs.pack.outputs.pack-dir-artifact-id"));
    expect(workflow.jobs.publish?.steps[publish]?.with?.["pack-dir-artifact-id"]).toBe(
      expr("needs.pack.outputs.pack-dir-artifact-id"),
    );
  });

  it("uploads the plan under a name of its own, archived", () => {
    // select-mode's artifact in the same run is named publish-plan.json, and an unarchived upload
    // takes its name from the file, so a second one is refused.
    const upload = workflow.jobs.pack?.steps.find((s) =>
      s.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(upload?.with?.name).toBeTruthy();
    expect(upload?.with?.name).not.toBe("publish-plan.json");
    expect(upload?.with?.name).not.toBe("publish-plan");
    expect(upload?.with?.archive).toBeUndefined();
  });

  /**
   * Whether a publish step's `script` input keeps the release on `next`. Without one the action
   * publishes the pack folder, and the guard has checked its plan. With one the action ignores the
   * folder and the CLI makes its own plan, which the guard doesn't see, so the script must carry
   * the tag itself. RELEASING.md's Troubleshooting names this one.
   */
  const SCRIPT_ON_NEXT = "pnpm exec changeset publish --tag next";
  const scriptKeepsNext = (script: string | undefined) =>
    script === undefined || script === SCRIPT_ON_NEXT;

  it("accepts no script, or the script with the tag next, and nothing else", () => {
    expect(scriptKeepsNext(undefined)).toBe(true);
    expect(scriptKeepsNext(SCRIPT_ON_NEXT)).toBe(true);
    expect(scriptKeepsNext("pnpm exec changeset publish")).toBe(false);
    expect(scriptKeepsNext("pnpm exec changeset publish --tag latest")).toBe(false);
    expect(scriptKeepsNext("pnpm exec changeset publish --tag beta")).toBe(false);
  });

  it("publishes the pack folder, or runs a script that carries the tag next", () => {
    const publish = workflow.jobs.publish?.steps.find((s) =>
      s.uses?.startsWith("changesets/action/publish@"),
    );
    expect(publish).toBeDefined();
    expect(scriptKeepsNext(publish?.with?.script), `script: ${publish?.with?.script}`).toBe(true);
  });

  it("guards the folder it downloaded, and neither step may fail quietly", () => {
    const steps = workflow.jobs.publish?.steps ?? [];
    const guard = steps.find((s) => /release-next\.mjs guard /.test(s.run ?? ""));
    const download = steps.find((s) => s.uses?.startsWith("actions/download-artifact@"));
    const folder = (v: string | undefined) => v?.replaceAll(expr("runner.temp"), "$RUNNER_TEMP");
    expect(guard?.run?.split(" ").pop()).toBe(`"${folder(download?.with?.path)}"`);
    expect(guard?.["continue-on-error"]).toBeUndefined();
    expect(download?.["continue-on-error"]).toBeUndefined();
  });

  it("gives only the publish job the right to publish", () => {
    for (const [name, job] of Object.entries(workflow.jobs)) {
      expect(job.permissions?.["id-token"] === "write", name).toBe(name === "publish");
    }
  });
});
