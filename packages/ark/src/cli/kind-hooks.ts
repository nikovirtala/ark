import { type CommandSpec, type ToolCli, UsageError } from "@nikovirtala/ledger/cli";
import type { KindEntry } from "../kinds.js";

// `adr hooks install | uninstall | print` and the same of `issues` act on the one `ark` registration
// and on the merge drivers of every log, as `ark hooks` does, with a note (ARK-41, ARK-42). The
// kind's own command keeps `hooks run pre-commit` and `hooks trailers`, which act on its log only
// (ARK-38). The kinds can't import the suite, so the bins and `ark <kind>` put it in here.

const REGISTRATION = ["install", "uninstall", "print"];

function suiteHooks(tool: ToolCli, own: CommandSpec, kind: KindEntry): CommandSpec {
  return {
    ...own,
    async run(ctx) {
      const [action = ""] = ctx.positionals;
      if (!REGISTRATION.includes(action)) return own.run(ctx);
      const { runRegistration } = await import("../suite/hooks-install.js");
      return runRegistration(action, ctx, {
        version: tool.version,
        through: { kind },
        usage: `${tool.name} ${own.usage}`,
      });
    },
  };
}

/** `tool`, a kind's command line, with its `hooks` command's registration actions run for the suite. */
export function withSuiteHooks(tool: ToolCli, kind: KindEntry): ToolCli {
  const own = tool.commands.find((c) => c.name === "hooks");
  if (own === undefined) throw new UsageError(`${tool.name} has no hooks command`);
  return {
    ...tool,
    commands: tool.commands.map((c) => (c === own ? suiteHooks(tool, own, kind) : c)),
  };
}
