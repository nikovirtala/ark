import { detectHarnesses, setupPieces, toolSetup } from "@nikovirtala/ledger";
import { type CommandSpec, doctorCommand } from "@nikovirtala/ledger/cli";
import { agentsPointer } from "../init.js";
import { SKILL_MD } from "../skill.js";
import { wroteSkill } from "../skill-history.js";
import { openForCli } from "./open.js";

/**
 * `issues doctor [--fix-clone]` (design "doctor", ?60): reports what is missing or out of date in
 * the repository's agent setup against what the installed issues would write, with the command
 * that fixes each gap, and exits 1 when any piece is missing (R5). `--fix-clone` also installs
 * this clone's git hooks (R6). It checks the same pieces `issues init --setup` writes.
 */
export function issuesDoctorCommand(version: string): CommandSpec {
  return doctorCommand({
    tool: "issues",
    format: "issues-doctor/v1",
    async open({ io, flags }) {
      const log = await openForCli(io, flags);
      const harnesses = await detectHarnesses(log.git);
      const setup = await toolSetup(log, { tool: "issues", version, harnesses });
      return {
        log,
        spec: {
          pieces: setupPieces(setup),
          installedVersion: version,
          skill: { text: SKILL_MD, shipped: wroteSkill, pointer: agentsPointer },
        },
      };
    },
  });
}
