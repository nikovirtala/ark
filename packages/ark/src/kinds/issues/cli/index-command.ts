import {
  type IndexCommandOptions,
  indexCommand as ledgerIndexCommand,
} from "@nikovirtala/ledger/cli";
import { mergeIssueIndex, runIssueIndex } from "../log-index.js";
import { openForCli } from "./open.js";

/** Opens the issue log for `index`, for `issues index` and `ark index`. */
export const openIndex: IndexCommandOptions["open"] = async ({ io, flags }) => {
  const log = await openForCli(io, flags);
  return {
    autoCommit: log.issues.autoCommit,
    committed: log.issues.index === "committed",
    failOn: log.issues.failOn,
    run: (o) => runIssueIndex(log, o),
    merge: (args, o) => mergeIssueIndex(log, args, o),
  };
};

/** `issues index [--check] [--commit | --no-commit] [-m <message>]`. */
export const indexCommand = ledgerIndexCommand({
  tool: "issues",
  noun: "issue",
  checkHelp: "check that index.md is current instead of writing it",
  open: openIndex,
});
