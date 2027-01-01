/** Test-only: a repository with both kinds, scope globs and code anchors, for the tests of `ark for`. */
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { runAdrCli, runIssues, seedDecision, seedIssue } from "./for-fixture-tools.js";

/** The ids of what `forRepo` makes. */
export interface ForFixture {
  readonly repo: TempRepo;
  readonly decision: {
    /** ADR-0001, accepted, scope `src/*.ts` */
    readonly wide: string;
    /** ADR-0002, superseded by `newer`, scope `src/a.ts` */
    readonly old: string;
    /** ADR-0003, accepted, supersedes `old`, scope `src/b.ts` */
    readonly newer: string;
  };
  readonly issue: {
    /** ?1, open, scope `src/*.ts` */
    readonly wide: string;
    /** ?2, open, depends on ?1 (BLOCKED), scope `src/b.ts` */
    readonly blocked: string;
    /** ?3, closed as done, named by an anchor in `src/c.ts` */
    readonly done: string;
    /** ?4, open, named by an anchor in `src/a.ts`, implements ADR-0001 */
    readonly anchored: string;
  };
  /** HEAD before the anchors were written. */
  readonly before: string;
}

const run = (r: { status: number | null; stderr: string; stdout: string }, what: string) => {
  if (r.status !== 0) throw new Error(`${what}: ${r.stderr}${r.stdout}`);
};

/**
 * Three decisions and four issues, and these files:
 * `src/a.ts` (anchors `adr:<newer>` and `issue:<anchored>`), `src/b.ts`, `src/c.ts` (anchor
 * `issue:<done>`), `src/d.ts` (anchors `adr:zzzzzzzz` and `issue:yyyyyyyy`, which name nothing),
 * `README.md`, and `lib/x.ts`, which isn't tracked.
 */
export async function forRepo(): Promise<ForFixture> {
  const repo = await createTempRepo({
    files: {
      "README.md": "readme\n",
      "src/a.ts": "a\n",
      "src/b.ts": "b\n",
      "src/c.ts": "c\n",
      "src/d.ts": "d\n",
    },
  });
  const wide = await seedDecision(repo, "Use Postgres", { accept: true });
  const old = await seedDecision(repo, "Use cron", { accept: true });
  run(runAdrCli(repo, ["scope", wide, "--set", "src/*.ts"]), "adr scope");
  run(runAdrCli(repo, ["scope", old, "--set", "src/a.ts"]), "adr scope");
  const newer = await seedDecision(repo, "Use queues", { accept: true, supersedes: [old] });
  run(runAdrCli(repo, ["scope", newer, "--set", "src/b.ts"]), "adr scope");
  const issue = {
    wide: await seedIssue(repo, "Install Postgres"),
    blocked: await seedIssue(repo, "Migrate the schema"),
    done: await seedIssue(repo, "Write the runbook"),
    anchored: await seedIssue(repo, "Rotate the keys"),
  };
  run(runIssues(repo, ["scope", issue.wide, "--set", "src/*.ts"]), "issues scope");
  run(runIssues(repo, ["scope", issue.blocked, "--set", "src/b.ts"]), "issues scope");
  run(runIssues(repo, ["link", issue.blocked, issue.wide, "--rel", "depends-on"]), "issues link");
  run(runIssues(repo, ["link", issue.anchored, wide, "--rel", "implements"]), "issues link");
  run(runIssues(repo, ["close", issue.done, "--reason", "Runbook written"]), "issues close");
  await repo.stage("docs");
  await repo.commit("chore: scope and link the records");
  const head = () =>
    spawnSync("git", ["rev-parse", "HEAD"], {
      cwd: repo.root,
      env: { ...process.env, ...repo.env },
      encoding: "utf8",
    }).stdout.trim();
  const before = head();
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(repo.root, path)), { recursive: true });
    await writeFile(join(repo.root, path), text);
  };
  await write("src/a.ts", `// adr:${newer}\n// issue:${issue.anchored}\nexport const a = 1;\n`);
  await write("src/c.ts", `// issue:${issue.done}\nexport const c = 3;\n`);
  await write("src/d.ts", "// adr:zzzzzzzz\n// issue:yyyyyyyy\nexport const d = 4;\n");
  await repo.stage("src");
  await repo.commit("feat: anchor the records");
  await write("lib/x.ts", "export const x = 0;\n");
  return { repo, decision: { wide, old, newer }, issue, before };
}
