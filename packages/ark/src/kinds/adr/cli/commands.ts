import { sourcesCommand, type ToolCli, verifyCommand } from "@nikovirtala/ledger/cli";
import { acceptCommand } from "./accept.js";
import { deprecateCommand } from "./deprecate.js";
import { adrDoctorCommand } from "./doctor.js";
import { forCommand } from "./for.js";
import { hooksCommand } from "./hooks.js";
import { indexCommand } from "./index-command.js";
import { initCommand } from "./init.js";
import { linkCommand } from "./link.js";
import { listCommand } from "./list.js";
import { mcpCommand } from "./mcp.js";
import { newCommand } from "./new.js";
import { noteCommand } from "./note.js";
import { rejectCommand } from "./reject.js";
import { scopeCommand } from "./scope.js";
import { searchCommand } from "./search.js";
import { showCommand } from "./show.js";
import { openSources, openVerify } from "./suite.js";
import { supersedeCommand } from "./supersede.js";
import { withdrawCommand } from "./withdraw.js";

/** ledger's shared `verify` (`openVerify`) and `sources fetch` (`openSources`). */
const verify = verifyCommand({ open: openVerify });
const sources = sourcesCommand({ format: "adr-sources/v1", tool: "adr", open: openSources });

/** The `adr` tool: its commands, for ledger's `runCli`. */
export function adrCli(version: string): ToolCli {
  return {
    name: "adr",
    version,
    summary: "Architecture decision records kept as event logs in git.",
    commands: [
      initCommand(version),
      newCommand,
      acceptCommand,
      rejectCommand,
      withdrawCommand,
      deprecateCommand,
      supersedeCommand,
      noteCommand,
      linkCommand,
      scopeCommand,
      indexCommand,
      hooksCommand(version),
      adrDoctorCommand(version),
      forCommand,
      listCommand,
      showCommand,
      searchCommand,
      verify,
      sources,
      mcpCommand(version),
    ],
  };
}
