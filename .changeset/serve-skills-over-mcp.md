---
"@nikovirtala/adr": minor
"@nikovirtala/issues": minor
"@nikovirtala/ledger": minor
---

`adr mcp` and `issues mcp` now serve their agent skill through the MCP Skills extension (`io.modelcontextprotocol/skills`, SEP-2640), from the same text `init` writes, so a client that supports the extension (Claude Code) lists the skill of exactly the version it started, with no SKILL.md to keep in step. The server's instructions end with the skill's name and URI, and a client without the extension reads `skill://adr/SKILL.md` (or `skill://issues/SKILL.md`) with `resources/read`. The server info names the tool and its version. `init --skill` and `init --setup` still write the files for every harness. `doctor` reports an installed SKILL.md that differs from the one the installed version serves (`skill-differs`, never exit 1), with the fix.

ledger's `serveMcp` moves to `@modelcontextprotocol/server` 2.4.0 (exact pin). A missing resource now answers -32602 instead of -32002, as the SDK answers it on every protocol revision. The capabilities say `listChanged: false` for tools, resources and prompts. `McpServerSpec` gains `skills`, `@nikovirtala/ledger/mcp` exports `skillUri`, `skillInstructions` and `SKILLS_CACHE_HINT`, `DoctorSpec` gains `skill`, `GapKind` gains `skill-differs`, and ledger exports `skillFileHarnesses`, `skillFileDirs` and `allSkillFileDirs`.
