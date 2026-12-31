import {
  exitCode,
  type Finding,
  findingsReport,
  formatGithub,
  formatText,
  type JsonValue,
  type SourceStatus,
} from "@nikovirtala/ledger";
import {
  parseVerifyFlags,
  VERIFY_OPTIONS,
  VERIFY_USAGE,
  verifyOpenedLog,
} from "@nikovirtala/ledger/cli";
import type { CliCommand } from "../shared/types.js";
import { suiteCommand } from "./command.js";
import { presentKinds, rejectRoot, unique } from "./common.js";

/**
 * `ark verify [--staged | --base <ref>] [--fetch-sources] [--format text|json|github]` (ARK-25,
 * ARK-38): each kind the repository has runs its own checks, judged by its own `[verify] fail_on`;
 * the findings go into one `ledger-findings/v1` report whose `ok` is true only when every kind
 * passes its own `fail_on`. Exits 1 if any kind fails.
 */
export const verifyCommand: CliCommand = suiteCommand({
  name: "verify",
  summary: "check every log against its rules",
  usage: VERIFY_USAGE,
  options: VERIFY_OPTIONS,
  positionals: { min: 0, max: 0, names: [] },
  ref: "read",
  root: "reject",
  async run({ io, flags, values }) {
    rejectRoot(flags, "verify");
    const { mode, format, fetchSources } = parseVerifyFlags(flags, values);
    // The kinds are the ones in the tree that `verify` reads.
    const kinds = await presentKinds(
      io,
      mode.type === "staged"
        ? { tree: "index" }
        : flags.ref === null
          ? { tree: "worktree" }
          : { tree: "ref", ref: flags.ref },
    );
    const findings: Finding[] = [];
    const notes: string[] = [];
    const sources: SourceStatus[] = [];
    let withSources = false;
    let exit: 0 | 1 = 0;
    for (const kind of kinds) {
      const open = await kind.loadVerify();
      const log = await open({ io, flags, mode, fetchSources });
      const run = await verifyOpenedLog(log, mode, format);
      findings.push(...run.findings);
      notes.push(...run.notes);
      if (run.report.sources !== undefined) {
        withSources = true;
        sources.push(...run.report.sources);
      }
      if (exitCode(run.findings, run.report) === 1) exit = 1;
    }
    // The same source read by two kinds is one entry.
    const distinct = [...new Map(sources.map((s) => [JSON.stringify(s), s])).values()];
    const report = {
      ...findingsReport(findings, {
        failOn: "error",
        ...(withSources ? { sources: distinct } : {}),
      }),
      ok: exit === 0,
    };
    const text =
      format === "json"
        ? `${JSON.stringify(report, null, 2)}\n`
        : format === "github"
          ? formatGithub(findings)
          : formatText(findings);
    const merged = unique(notes);
    return {
      exit,
      json: report as unknown as JsonValue,
      text,
      ...(merged.length === 0 ? {} : { notes: merged }),
    };
  },
});
