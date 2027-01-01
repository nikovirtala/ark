/**
 * Test-only: the repository of the worked example "My open bugs" (design ark-package.md), for the
 * tests of `ark list` and `ark_list`. `main` holds two accepted decisions and three issues
 * labelled `type:bug` and assigned to niko@example.com (`?1` open, `?2` in progress, `?3` open);
 * the branch `work`, which stays checked out, supersedes the first decision and closes `?3`. So
 * on `work` it is the example (ADR-0001 superseded, ADR-0002 accepted, `?1` open, `?2` in progress,
 * `?3` closed), and `--since main` lists the two that changed. The example's numbers (ADR-0011,
 * ADR-0012, `?12` to `?14`) are here 1, 2 and 1 to 3, because each record costs a commit.
 */
import { spawnSync } from "node:child_process";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { seedDecision, seedSupersession } from "../kinds/adr/test-support/cli.js";
import { runIssues, seedIssue } from "../kinds/issues/test-support/cli.js";

/** The person of the example, whom an agent acts for. */
export const NIKO = "niko@example.com";
/** The environment of the agent that acts for `NIKO`. */
export const AS_NIKO = { ARK_AGENT: "agent-a", ARK_ON_BEHALF_OF: NIKO };

export interface ListFixture {
  readonly repo: TempRepo;
  readonly decision: {
    /** ADR-0001: superseded on `work` */
    readonly old: string;
    /** ADR-0002: accepted */
    readonly current: string;
    /** With `extra`: a proposal, with no number. */
    readonly proposed: string | null;
  };
  readonly issue: {
    /** ?1: open, type:bug, niko */
    readonly open: string;
    /** ?2: in progress, type:bug, niko */
    readonly progress: string;
    /** ?3: closed on `work`, type:bug, niko */
    readonly closed: string;
    /** With `extra`: ?4, open, type:feature, someone else. */
    readonly other: string | null;
  };
}

const git = (repo: TempRepo, args: readonly string[]) => {
  const r = spawnSync("git", args, {
    cwd: repo.root,
    env: { ...process.env, ...repo.env },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
};

const issues = (repo: TempRepo, args: readonly string[]) => {
  const r = runIssues(repo, args);
  if (r.status !== 0) throw new Error(`issues ${args.join(" ")}: ${r.stderr}${r.stdout}`);
};

/**
 * The repository of the example. With `extra`, it also has a proposed decision (no number) and
 * `?4`, open, labelled `type:feature` and assigned to someone else, so the filters have something
 * to leave out; `extra: false` is the example as it stands.
 */
export async function listRepo(o: { readonly extra?: boolean } = {}): Promise<ListFixture> {
  const repo = await createTempRepo({ files: { "README.md": "readme\n" } });
  const old = await seedDecision(repo, "Use cron", { accept: true });
  const current = await seedDecision(repo, "Use queues", { accept: true });
  const bug = { labels: ["type:bug"] };
  const open = await seedIssue(repo, "Crash on save", bug);
  const progress = await seedIssue(repo, "Crash on load", bug);
  const closed = await seedIssue(repo, "Crash on exit", bug);
  for (const id of [open, progress, closed]) issues(repo, ["assign", id, "--add", NIKO]);
  issues(repo, ["start", progress]);
  let proposed: string | null = null;
  let other: string | null = null;
  if (o.extra === true) {
    proposed = await seedDecision(repo, "Use Redis", { accept: false });
    other = await seedIssue(repo, "Add dark mode", { labels: ["type:feature"] });
    issues(repo, ["assign", other, "--add", "other@example.com"]);
  }
  await repo.stage("docs");
  await repo.commit("chore: the decisions and issues");
  git(repo, ["switch", "-c", "work"]);
  await seedSupersession(repo, old, current);
  issues(repo, ["close", closed, "--reason", "Fixed"]);
  await repo.stage("docs");
  await repo.commit("chore: supersede a decision and close an issue");
  return { repo, decision: { old, current, proposed }, issue: { open, progress, closed, other } };
}
