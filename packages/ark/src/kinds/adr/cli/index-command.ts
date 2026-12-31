import {
  type IndexCommandOptions,
  indexCommand as ledgerIndexCommand,
} from "@nikovirtala/ledger/cli";
import { mergeDecisionIndex, runDecisionIndex } from "../log-index.js";
import { openForCli } from "./open.js";

/** Opens adr's log for `index`, for `adr index` and `ark index`. */
export const openIndex: IndexCommandOptions["open"] = async ({ io, flags }) => {
  const log = await openForCli(io, flags);
  return {
    autoCommit: log.adr.autoCommit,
    committed: log.adr.index === "committed",
    failOn: log.adr.failOn,
    run: (o) => runDecisionIndex(log, o),
    merge: (args, o) => mergeDecisionIndex(log, args, o),
  };
};

/** `adr index [--check] [--commit | --no-commit] [-m <message>]` (design 2b §4.5). */
export const indexCommand = ledgerIndexCommand({
  tool: "adr",
  noun: "decision",
  open: openIndex,
});
