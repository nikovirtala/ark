/** Test-only: a repository with both kinds and links between them, for the tests of `ark show`. */
import { spawnSync } from "node:child_process";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { openDecisionLog } from "../kinds/adr/log.js";
import { REPO_HUMAN, seedDecision } from "../kinds/adr/test-support/cli.js";
import { deprecateDecision } from "../kinds/adr/write.js";
import { runIssues, seedIssue } from "../kinds/issues/test-support/cli.js";

/** The ids of what `showRepo` makes, and the commit before its links. */
export interface ShowFixture {
  readonly repo: TempRepo;
  readonly decision: {
    /** ADR-0001, accepted, implemented by `issue.impl` and `issue.second` */
    readonly base: string;
    /** ADR-0002, superseded by `newer` */
    readonly old: string;
    /** ADR-0003, accepted, supersedes `old` */
    readonly newer: string;
    /** ADR-0004, deprecated */
    readonly deprecated: string;
  };
  readonly issue: {
    /** ?1, open, implements ADR-0001 */
    readonly impl: string;
    /** ?2, open, implements ADR-0001, with a comment and the scope `src/*.ts` */
    readonly second: string;
    /** ?3, open, blocks `blocked` */
    readonly blocker: string;
    /** ?4, open, depends on ?3: BLOCKED */
    readonly blocked: string;
    /** ?5, open, the issue `dup` duplicates */
    readonly canonical: string;
    /** ?6, closed as a duplicate of ?5 */
    readonly dup: string;
    /** ?7, closed as done */
    readonly done: string;
  };
  /** HEAD before any issue was linked or closed. */
  readonly before: string;
}

/** Runs the built `issues` in `repo` and fails the setup when it exits non-zero. */
function issues(repo: TempRepo, args: readonly string[]): void {
  const r = runIssues(repo, args);
  if (r.status !== 0) throw new Error(`issues ${args.join(" ")}: ${r.stderr}${r.stdout}`);
}

export const head = (repo: TempRepo): string => {
  const r = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: repo.root,
    env: { ...process.env, ...repo.env },
    encoding: "utf8",
  });
  return r.stdout.trim();
};

/** A repository with four decisions and seven issues, linked and closed through the tools. */
export async function showRepo(): Promise<ShowFixture> {
  const repo = await createTempRepo({ files: { "README.md": "readme\n", "src/a.ts": "x\n" } });
  const base = await seedDecision(repo, "Use Postgres", { accept: true });
  const old = await seedDecision(repo, "Use cron", { accept: true });
  const newer = await seedDecision(repo, "Use queues", { accept: true, supersedes: [old] });
  const deprecated = await seedDecision(repo, "Use Mongo", { accept: true });
  const log = await openDecisionLog({ cwd: repo.root, gitOptions: { env: repo.env } });
  const dep = await deprecateDecision(
    log,
    { id: deprecated, reason: "Replaced.", actor: REPO_HUMAN },
    { commit: true },
  );
  if (!dep.ok) throw new Error("could not deprecate");
  const issue = {
    impl: await seedIssue(repo, "Install Postgres"),
    second: await seedIssue(repo, "Migrate the schema"),
    blocker: await seedIssue(repo, "Provision the host"),
    blocked: await seedIssue(repo, "Deploy the service"),
    canonical: await seedIssue(repo, "Rotate the keys"),
    dup: await seedIssue(repo, "Rotate keys again"),
    done: await seedIssue(repo, "Write the runbook"),
  };
  const before = head(repo);
  issues(repo, ["link", issue.impl, base, "--rel", "implements"]);
  issues(repo, ["link", issue.second, base, "--rel", "implements"]);
  issues(repo, ["comment", issue.second, "Needs the new schema."]);
  issues(repo, ["scope", issue.second, "--add", "src/*.ts"]);
  issues(repo, ["link", issue.blocked, issue.blocker, "--rel", "depends-on"]);
  issues(repo, [
    "close",
    issue.dup,
    "--resolution",
    "duplicate",
    "--duplicate-of",
    issue.canonical,
    "--reason",
    "Same fix.",
  ]);
  issues(repo, ["close", issue.done, "--reason", "Runbook written"]);
  await repo.stage("docs");
  await repo.commit("chore: link and close issues");
  return { repo, decision: { base, old, newer, deprecated }, issue, before };
}
