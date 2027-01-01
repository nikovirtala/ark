import { type CommandSpec, hooksCommand as sharedHooksCommand } from "@nikovirtala/ledger/cli";
import {
  addHookTrailers,
  installDecisionHooks,
  printDecisionHooks,
  runPreCommitHook,
  uninstallDecisionHooks,
} from "../hooks.js";
import { openForCli } from "./open.js";

/**
 * `adr hooks install | uninstall | print --manager … | run pre-commit | trailers <message-file>`
 * (design 2b D4, D8, §4.3): adr's git hooks through ledger's shims, shared with other ark tools.
 * The `adr` and `ark adr` commands run `install`, `uninstall` and `print` as `ark hooks` does, for
 * every log, with a note (`src/cli/kind-hooks.ts`, which a kind can't import); `run` and `trailers`
 * are this kind's own, on its log only.
 */
export const hooksCommand = (version: string): CommandSpec =>
  sharedHooksCommand({
    tool: "adr",
    version,
    open: ({ io, flags, reader }) =>
      openForCli(io, flags, reader === "index" ? { reader: "index" } : {}),
    install: installDecisionHooks,
    uninstall: uninstallDecisionHooks,
    print: printDecisionHooks,
    preCommit: runPreCommitHook,
    trailers: addHookTrailers,
  });
