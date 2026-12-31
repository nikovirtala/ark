import { type PreCommitHookResult, templateHistoryRef } from "@nikovirtala/ledger";
import type {
  CliIO,
  GlobalFlags,
  SourcesCommandOptions,
  VerifyCommandOptions,
} from "@nikovirtala/ledger/cli";
import { addHookTrailers, runPreCommitHook } from "../hooks.js";
import { adrKind } from "../kind.js";
import { decisionSourceConfigs, readDecisionSources } from "../sources.js";
import { adrChecks, decisionVerifyInputs } from "../verify.js";
import { openForCli } from "./open.js";

// What `ark verify`, `ark sources` and `ark hooks` take of this kind. `adr verify`, `adr sources`
// and `adr hooks` run the same functions, so the suite commands and the kind's can't differ.

/**
 * ledger's shared `verify`: the log as the mode reads it (the index for `--staged`, else the
 * `--ref` tree or the work tree), every phase-1 check, and `[verify] fail_on`.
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
  const sources = await readDecisionSources(log, {
    fetch: fetchSources ? "network" : "cache",
  });
  return {
    git: log.git,
    kind: adrKind,
    layout: log.layout,
    checks: adrChecks(log, await templateHistoryRef(log.git, mode), sources),
    failOn: log.adr.failOn,
    notes: [...log.notes, ...sources.notes],
    widenOn: decisionVerifyInputs(log),
    ...((log.config?.sources ?? []).length === 0 ? {} : { sources: sources.statuses }),
  };
};

/** ledger's shared `sources fetch`, over the `kind = "adr"` entries of `[[sources]]`. */
export const openSources: SourcesCommandOptions["open"] = async ({ io, flags }) => {
  const log = await openForCli(io, flags);
  return {
    git: log.git,
    ...decisionSourceConfigs(log),
    configPath: log.configPath,
    notes: log.notes,
  };
};

/** `adr hooks run pre-commit`: the work tree's log and the index's, then the hook's three steps. */
export async function preCommit(ctx: {
  readonly io: CliIO;
  readonly flags: GlobalFlags;
}): Promise<PreCommitHookResult> {
  const worktree = await openForCli(ctx.io, ctx.flags);
  const index = await openForCli(ctx.io, ctx.flags, { reader: "index" });
  return runPreCommitHook({ worktree, index, env: ctx.io.env });
}

/** `adr hooks trailers <message-file>`, on the absolute path of the message file. */
export async function trailers(
  ctx: { readonly io: CliIO; readonly flags: GlobalFlags },
  messageFile: string,
) {
  const log = await openForCli(ctx.io, ctx.flags);
  const doc = await addHookTrailers(log, messageFile);
  return { doc, notes: [...log.notes] };
}
