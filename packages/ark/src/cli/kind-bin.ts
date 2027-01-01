import { type CliIO, runCli, type ToolCli } from "@nikovirtala/ledger/cli";
import { kindNamed } from "../kinds.js";
import { withSuiteHooks } from "./kind-hooks.js";

/**
 * Runs `tool`, the command line of the kind `name`, as its bin (`adr`, `issues`) does: the kind's
 * own commands, with `hooks install | uninstall | print` those of the suite. The bin imports its
 * kind's command line itself, so it loads no other kind's code to run it.
 */
export function runKindCli(name: string, tool: ToolCli, io: CliIO): Promise<0 | 1 | 2> {
  const kind = kindNamed(name);
  if (kind === undefined) throw new Error(`no kind named ${name}`);
  return runCli(withSuiteHooks(tool, kind), io);
}
