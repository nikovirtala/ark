import { type CommandSpec, commandHelp, runCli, type ToolCli } from "@nikovirtala/ledger/cli";
import type { CliCommand } from "../shared/types.js";

// A suite command is a ledger `CommandSpec`, as a kind's command is, so `ark verify` parses its
// flags, prints its help and reports its errors and notes as `ark adr verify` does, under the
// name `ark`. This file and its siblings import no kind: they reach the kinds through `KINDS`
// (kind-boundaries.test.ts), so a kind that is added is a suite command's kind without a change.

const toolOf = (spec: CommandSpec, version: string): ToolCli => ({
  name: "ark",
  version,
  summary: "ark's tools in one command.",
  commands: [spec],
});

/**
 * The command `ark <spec.name>` that runs `spec` over every kind the repository has. A command that
 * needs the running version (`hooks install` pins it) is given as a function of it.
 */
export function suiteCommand(make: CommandSpec | ((version: string) => CommandSpec)): CliCommand {
  const specOf = (version: string) => (typeof make === "function" ? make(version) : make);
  const base = specOf("");
  return {
    name: base.name,
    summary: base.summary,
    help: () => commandHelp(toolOf(base, ""), base),
    run: (io, version, args) => {
      const spec = specOf(version);
      return runCli(toolOf(spec, version), { ...io, argv: [spec.name, ...args] });
    },
  };
}
