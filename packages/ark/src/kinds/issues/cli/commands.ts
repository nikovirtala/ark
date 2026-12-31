import {
  type CommandSpec,
  sourcesCommand,
  type ToolCli,
  verifyCommand,
} from "@nikovirtala/ledger/cli";
import { commentCommand } from "./comment.js";
import { issuesDoctorCommand } from "./doctor.js";
import { editCommand } from "./edit.js";
import { forCommand } from "./for.js";
import { hooksCommand } from "./hooks.js";
import { indexCommand } from "./index-command.js";
import { initCommand } from "./init.js";
import { closeCommand, reopenCommand, startCommand, stopCommand } from "./lifecycle.js";
import { linkCommand, unlinkCommand } from "./link.js";
import { listCommand } from "./list.js";
import { mcpCommand } from "./mcp.js";
import { newCommand } from "./new.js";
import { readyCommand } from "./ready.js";
import { searchCommand } from "./search.js";
import { assignCommand, labelCommand, scopeCommand } from "./sets.js";
import { showCommand } from "./show.js";
import { openSources, openVerify } from "./suite.js";
import { workCommand } from "./work.js";

/** ledger's shared `verify` (`openVerify`) and `sources fetch` (`openSources`). */
const verify: CommandSpec = verifyCommand({ open: openVerify });
const sources: CommandSpec = sourcesCommand({
  format: "issues-sources/v1",
  tool: "issues",
  open: openSources,
});

/** The `issues` tool: its commands, for ledger's `runCli`. */
export function issuesCli(version: string): ToolCli {
  return {
    name: "issues",
    version,
    summary: "Issue tracking kept as event logs in git.",
    commands: [
      initCommand(version),
      newCommand,
      editCommand,
      startCommand,
      stopCommand,
      closeCommand,
      reopenCommand,
      assignCommand,
      labelCommand,
      commentCommand,
      linkCommand,
      unlinkCommand,
      scopeCommand,
      indexCommand,
      forCommand,
      readyCommand,
      workCommand,
      listCommand,
      showCommand,
      searchCommand,
      verify,
      sources,
      hooksCommand(version),
      issuesDoctorCommand(version),
      mcpCommand(version),
    ],
  };
}
