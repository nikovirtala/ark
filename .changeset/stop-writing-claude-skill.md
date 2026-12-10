---
"@nikovirtala/adr": minor
"@nikovirtala/issues": minor
"@nikovirtala/ledger": minor
---

`adr init --setup` and `issues init --setup` no longer write `.claude/skills/<tool>/SKILL.md`: Claude Code (2.1.331 or later) loads the skill that `adr mcp` and `issues mcp` serve through the MCP Skills extension, always at the version the server runs. Kiro keeps its file in `.kiro/skills/<tool>/SKILL.md`, since it isn't listed as supporting the extension. Rerunning `init --setup` in a repository set up by 0.11.0 or older removes the Claude Code copy init wrote (when its text is one a release wrote, so an edited copy stays, with a note naming `init --setup --force claude.skill.<tool>`), the emptied directories, and rewrites the `AGENTS.md` pointer line init wrote for it, in the current wording or in the one adr 0.4.0 to 0.8.0 and issues 0.5.0 to 0.8.0 wrote, to name the Kiro file, or `skill://<tool>/SKILL.md` when no file is written. Other skills in `.claude/skills` are never touched. `init --skill` still writes the file where asked: alone to `.claude/skills/<tool>`, with `--skill-dir` to that directory, with `--setup` for every chosen harness.

`doctor` reports a leftover copy for a harness that loads served skills as `skill-redundant`, and a pointer line naming a SKILL.md that isn't there as `skill-pointer`; neither makes it exit 1. `skill-differs` stays for Kiro.

ledger: `skillFileHarnesses` leaves out harnesses that load served skills (`loadsServedSkills`, with its cited source per harness), and exports `servedSkillHarnesses`, `servedSkillUri`, `retiredSkillCopies`, `setupSkillOption` and `isShippedSkill`. `ToolInitOptions.skill` gains `served` and `retire`; retired copies are reported in the result's `removed`. `DoctorSpec.skill` gains `shipped` and `pointer`, and `GapKind` gains `skill-redundant` and `skill-pointer`. `adr-init/v1` gains `removed` (as `issues-init/v1` has), and both list a removed copy there.
