import { type PreCommitHookResult, templateHistoryRef } from "@nikovirtala/ledger";
import type {
  CliIO,
  GlobalFlags,
  SourcesCommandOptions,
  VerifyCommandOptions,
} from "@nikovirtala/ledger/cli";
import { addHookTrailers, runPreCommitHook } from "../hooks.js";
import { issueKind } from "../kind.js";
import { readDecisionLog, readIssueSources } from "../sources.js";
import { issuesChecks, issueVerifyInputs } from "../verify.js";
import { openForCli } from "./open.js";

// What `ark verify`, `ark sources` and `ark hooks` take of this kind. `issues verify`,
// `issues sources` and `issues hooks` run the same functions, so the suite commands and the
// kind's can't differ.

/**
 * ledger's shared `verify`: the issue log and the local decision log as the mode reads them (the
 * index for `--staged`, else the `--ref` tree or the work tree), every check of this version, and
 * `[verify] fail_on`.
 */
export const openVerify: VerifyCommandOptions["open"] = async ({
  io,
  flags,
  mode,
  fetchSources,
}) => {
  const log = await openForCli(io, flags, {
    reader: mode.type === "staged" ? "index" : "worktree",
  });
  const decisions = await readDecisionLog(log);
  const sources = await readIssueSources(log, {
    decisions,
    fetch: fetchSources ? "network" : "cache",
  });
  const configured = log.config?.sources ?? [];
  return {
    git: log.git,
    kind: issueKind,
    layout: log.layout,
    checks: issuesChecks(
      log,
      await templateHistoryRef(log.git, mode),
      sources.logs,
      sources.statuses,
      decisions?.log === undefined ? undefined : [decisions.log],
    ),
    failOn: log.issues.failOn,
    notes: [...log.notes, ...sources.notes],
    widenOn: issueVerifyInputs(log, decisions),
    ...(configured.length === 0 ? {} : { sources: sources.statuses }),
  };
};

/** ledger's shared `sources fetch`; issues reads every kind its config accepts. */
export const openSources: SourcesCommandOptions["open"] = async ({ io, flags }) => {
  const log = await openForCli(io, flags);
  return {
    git: log.git,
    sources: log.config?.sources ?? [],
    skipped: [],
    configPath: log.configPath,
    notes: log.notes,
  };
};

/** `issues hooks run pre-commit`: the work tree's log and the index's, then the hook's steps. */
export async function preCommit(ctx: {
  readonly io: CliIO;
  readonly flags: GlobalFlags;
}): Promise<PreCommitHookResult> {
  const worktree = await openForCli(ctx.io, ctx.flags);
  const index = await openForCli(ctx.io, ctx.flags, { reader: "index" });
  return runPreCommitHook({ worktree, index, env: ctx.io.env });
}

/** `issues hooks trailers <message-file>`, on the absolute path of the message file. */
export async function trailers(
  ctx: { readonly io: CliIO; readonly flags: GlobalFlags },
  messageFile: string,
) {
  const log = await openForCli(ctx.io, ctx.flags);
  const doc = await addHookTrailers(log, messageFile);
  return { doc, notes: [...log.notes, ...doc.notes] };
}
