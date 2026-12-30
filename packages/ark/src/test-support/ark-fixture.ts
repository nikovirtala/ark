/** Test-only: a repository with both kinds, in the states the policies tell apart. */
import type { Actor } from "@nikovirtala/ledger";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { openDecisionLog } from "../kinds/adr/log.js";
import { seedDecision } from "../kinds/adr/test-support/cli.js";
import { deprecateDecision, rejectDecision } from "../kinds/adr/write.js";
import { seedIssue } from "../kinds/issues/test-support/cli.js";
import { ADR_CONFIG, adrToml, commitFiles, ISSUES_CONFIG, issuesToml } from "./ark-mcp.js";

/** The temp repo's identity, who made everything the fixture holds (someone else to an agent). */
const REPO_HUMAN: Actor = Object.freeze({
  kind: "human",
  name: "Ledger Test",
  email: "ledger-test@example.com",
  agent: null,
  on_behalf_of: null,
});

/** The ids of what `suiteRepo` makes. */
export interface Fixture {
  readonly repo: TempRepo;
  readonly decision: {
    /** accepted, with two more accepted decisions to deprecate and supersede */
    readonly base: string;
    readonly v3: string;
    readonly deprecated: string;
    readonly rejected: string;
    /** proposed, one for each write that needs one of its own */
    readonly proposed: string;
    readonly replacer: string;
    readonly merger: string;
    /** accepted, to supersede with and to rescope */
    readonly pairA: string;
    readonly pairB: string;
  };
  readonly issue: {
    readonly open: string;
    readonly other: string;
    readonly third: string;
    readonly fourth: string;
  };
}

export interface SuiteOptions {
  /** The text of `docs/adr/adr.toml`; `null` writes none. Default: every policy on. */
  readonly adrConfig?: string | null;
  /** The text of `docs/issues/issues.toml`; `null` writes none. Default: every policy on. */
  readonly issuesConfig?: string | null;
}

/** Every policy that lets an agent write: both servers list every tool. */
export const ALL_ON = {
  adr: adrToml({ accept_requires_human: false, mcp_can_decide: true }),
  issues: issuesToml({ mcp_can_close: true, close_requires_human: false }),
};

/**
 * A repository with both kinds: ten decisions and four issues, made by the repo's own person
 * through the libraries, then the two config files (as `o` says) committed on top, so the content
 * was written under the defaults whatever the policies are.
 */
export async function suiteRepo(o: SuiteOptions = {}): Promise<Fixture> {
  const repo = await createTempRepo({
    files: {
      "README.md": "readme\n",
      "lib/a.ts": "export {};\n",
      "src/a.ts": "export {};\n",
      "docs/a.md": "# a\n",
    },
  });
  const accepted = (title: string) => seedDecision(repo, title, { accept: true });
  const proposed = (title: string) => seedDecision(repo, title, { accept: false });
  const base = await accepted("Use Postgres");
  const v3 = await accepted("Use queues");
  const deprecated = await accepted("Use cron");
  const rejected = await proposed("Use Mongo");
  const log = await openDecisionLog({ cwd: repo.root, gitOptions: { env: repo.env } });
  const after = await deprecateDecision(
    log,
    { id: deprecated, reason: "Replaced.", actor: REPO_HUMAN },
    { commit: true },
  );
  if (!after.ok) throw new Error("could not deprecate");
  const turned = await rejectDecision(
    log,
    { id: rejected, reason: "No.", actor: REPO_HUMAN },
    { commit: true },
  );
  if (!turned.ok) throw new Error("could not reject");
  const decision = {
    base,
    v3,
    deprecated,
    rejected,
    proposed: await proposed("Use Redis"),
    replacer: await proposed("Use Kafka"),
    merger: await proposed("Use merges"),
    pairA: await accepted("Use A"),
    pairB: await accepted("Use B"),
  };
  const issue = {
    open: await seedIssue(repo, "Login fails on Safari"),
    other: await seedIssue(repo, "Cache sessions"),
    third: await seedIssue(repo, "Add dark mode"),
    fourth: await seedIssue(repo, "Old workaround"),
  };
  const files: Record<string, string> = {};
  const adrConfig = o.adrConfig === undefined ? ALL_ON.adr : o.adrConfig;
  const issuesConfig = o.issuesConfig === undefined ? ALL_ON.issues : o.issuesConfig;
  if (adrConfig !== null) files[ADR_CONFIG] = adrConfig;
  if (issuesConfig !== null) files[ISSUES_CONFIG] = issuesConfig;
  if (Object.keys(files).length > 0) await commitFiles(repo, files);
  return { repo, decision, issue };
}
