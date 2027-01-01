/** Test-only: the suite commands (`ark verify`, `index`, `sources`, `hooks`) run in-process on a repository with both logs. */
import { createRequire } from "node:module";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { runArk } from "../cli/dispatch.js";
import { cliRepo, seedDecision } from "../kinds/adr/test-support/cli.js";
import { seedIssue } from "../kinds/issues/test-support/cli.js";

/** The version of the package under test, which `ark hooks install` pins when nothing else does. */
export const { version: ARK_VERSION } = createRequire(import.meta.url)("../../package.json") as {
  version: string;
};

export interface SuiteRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs `ark …args` on `repo` without a process: the dispatcher with the repository's hermetic
 * git environment (and `env` over it), in `cwd` (default the repository's root).
 */
export async function ark(
  repo: TempRepo,
  args: readonly string[],
  o: { readonly env?: NodeJS.ProcessEnv; readonly cwd?: string } = {},
): Promise<SuiteRun> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runArk(
    {
      argv: args,
      cwd: o.cwd ?? repo.root,
      env: {
        ...process.env,
        ...repo.env,
        ARK_AGENT: undefined,
        ARK_ON_BEHALF_OF: undefined,
        ...o.env,
      },
      stdout: { write: (s) => void out.push(s) },
      stderr: { write: (s) => void err.push(s) },
      interactive: false,
      stdoutIsTTY: false,
    },
    ARK_VERSION,
  );
  return { code, stdout: out.join(""), stderr: err.join("") };
}

/** `[verify] fail_on` for a config file. */
export const failOn = (level: "error" | "warning"): string => `[verify]\nfail_on = "${level}"\n`;

export interface DualRepo {
  readonly repo: TempRepo;
  /** The ids of the decision and the issue the repository starts with. */
  readonly decision: string;
  readonly issue: string;
}

/**
 * A repository with both logs, one decision and one issue each, committed, with the config files
 * `o` gives (default none: both logs are found by their events under the default roots).
 */
export async function dualRepo(
  o: { readonly adr?: string; readonly issues?: string } = {},
): Promise<DualRepo> {
  const repo = await cliRepo({
    ...(o.adr === undefined ? {} : { "docs/adr/adr.toml": o.adr }),
    ...(o.issues === undefined ? {} : { "docs/issues/issues.toml": o.issues }),
  });
  const decision = await seedDecision(repo, "Use Postgres");
  const issue = await seedIssue(repo, "Login fails on Safari");
  return { repo, decision, issue };
}

/** The `ledger-findings/v1` rules and files of a `--json` report, for a short assertion. */
export function ruleList(stdout: string): readonly string[] {
  const doc = JSON.parse(stdout) as { findings: { rule: string }[] };
  return doc.findings.map((f) => f.rule);
}

/** A file in an event directory that isn't an event: one `identity/stray-file` warning. */
export const strayFile = (root: string, subject: string): string =>
  `${root}/events/${subject}/notes.txt`;

export {
  cliRepo,
  linkAdrBin,
  runAdr,
  runGit,
  seedDecision,
} from "../kinds/adr/test-support/cli.js";
export { decisionSource } from "../kinds/adr/test-support/sources.js";
export { newIssue, runIssues, seedIssue } from "../kinds/issues/test-support/cli.js";
export { issueSource } from "../kinds/issues/test-support/sources.js";

/** A `[[sources]]` entry, of the kind `kind`, for a config file. */
export function sourceEntry(name: string, url: string, kind: "adr" | "issues"): string {
  return `\n[[sources]]\nname = "${name}"\nkind = "${kind}"\nurl = "${url}"\nref = "main"\n`;
}
