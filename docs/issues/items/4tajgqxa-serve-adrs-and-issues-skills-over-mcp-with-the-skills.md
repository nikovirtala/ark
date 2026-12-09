# Serve adr's and issues' skills over MCP with the Skills extension

## Problem
adr's and issues' agent skills reach a repository as files: `init --skill` and `init --setup` copy each SKILL.md into every harness's directory (`.claude/skills/`, `.kiro/skills/`), and every repository that uses ark keeps those copies in step with the tool version it pins. The copies drift. nikovirtala/blog carries a check (`scripts/check-skills.mjs`) only to fail its build when its two copies of a skill differ, and an upgrade of adr or issues leaves the old skill in place until someone reruns init.

The MCP Skills extension (`io.modelcontextprotocol/skills`, SEP-2640, Final since 13 September 2026) lets a server publish its skills, so a client lists and loads them from the server it already starts. kiro-remote does this since 26 November 2026 (its ADR m58zvahh, accepted on 9 December 2026): the `kiro-remote-sessions` skill is served from its MCP server, and Claude lists it as soon as the server is connected. adr and issues already start as MCP servers pinned to the project's version, so their skills could ship the same way, always at that version.

## Proposal
1. `adr mcp` and `issues mcp` declare the Skills extension and serve their skill (the SKILL.md `init --skill` writes today) through `skills/list` and `skills/get`, from the same source as the installed file, so the two can't differ.
2. Clients without the extension keep working: the server's instructions text points at the skill, and `init --setup` keeps writing the files for harnesses that can't load served skills (Kiro, Claude Desktop, as of December 2026). For a harness that can, setup stops writing the file, or writes it only when asked.
3. `doctor` reports an installed SKILL.md that differs from the one the pinned server serves.

The MCP servers are on `@modelcontextprotocol/sdk` 1.32.2; the extension ships in `@modelcontextprotocol/server` 2.x, where kiro-remote pins 2.4.0 because the Skills support is experimental there. Moving the SDK and choosing between that and serving the extension by hand is an architecture decision, so the work starts with an ADR, with kiro-remote's m58zvahh as prior art.

## Alternatives
- **Keep the files and check them for drift in each repository**, as the blog does: every repository rebuilds the same check, and an upgrade still leaves stale copies.
- **Serve the skill as an MCP prompt or resource on SDK 1.x:** no client loads those on its own, so the agent never reads it (kiro-remote's ADR m58zvahh, option 4).

## Done when
- An ADR in this repository decides how adr's and issues' MCP servers serve the Skills extension (SDK move or by hand), and it is accepted.
- With the servers connected, Claude Code lists the adr and issues skills from the servers, at the pinned version, with no SKILL.md in the repository.
- A client without the extension still gets a pointer to the skill in the server's instructions, and `init --setup` still writes the files for the harnesses that need them.
- A test keeps the served SKILL.md equal to the one `init --skill` writes.
- `doctor` notes an installed SKILL.md that differs from the served one.
- The adr and issues READMEs and `docs/03-setup-v1.md` say which harnesses get served skills and which get files.
