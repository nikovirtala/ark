# Serve adr's and issues' skills through the MCP Skills extension on the v2 SDK

## Context
ark's adr and issues MCP servers run on @modelcontextprotocol/sdk 1.32.2, and their skills reach a repository only as copied SKILL.md files, one per harness (`init --skill`, `init --setup`). The copies drift from each other and from the tool version the repository pins (issue ?106). The MCP Skills extension (io.modelcontextprotocol/skills, SEP-2640, Final since 13 September 2026) lets a server publish its skills through skills/list and skills/get, so a client lists and loads the skill from the server it already starts, at that server's version. Claude Code lists server skills since v2.1.331 and claude.ai has it in public beta; the ext-skills host list names no Kiro or Claude Desktop support, so those need the files (sources: github.com/modelcontextprotocol/ext-skills docs/implementations.md and modelcontextprotocol.io/extensions/client-matrix, read 9 December 2026).

@modelcontextprotocol/server 2.4.0 and later ship the extension (`ext/skills`: `SkillCatalog`, attached to the high-level `McpServer`); 2.5.0 (8 December 2026) adds nothing this change needs: its release notes don't mention skills, and its additions (a general `extensions` option, OpenTelemetry, a custom logger) are unused here. It was also under a day old, which pnpm's release-age guard (`minimumReleaseAge`) rejects, and that guard stays on. The SDK marks `attach` experimental. 1.32.2 is the last 1.x and has no skills support. The extension is an ordinary set of JSON-RPC methods plus a capability, so it could also be answered by hand on 1.x. kiro-remote faced the same choice and moved to 2.x (its ADR m58zvahh, accepted 9 December 2026).

Measurement: a scratch branch moved ledger's `serveMcp` (the one place all adr and issues servers are built) to the 2.4.0 `McpServer` (the same 11 tests failed on 2.5.0). The change is 3 files, +44/-47 lines (serve.ts, uri.ts, types.ts). Of 272 tests in the MCP-related files of ledger, adr and issues, 261 passed unchanged and 11 failed, from four causes: (1) a missing resource now answers -32602, never -32002, because the SDK maps it on every protocol revision (8 tests); (2) the SDK adds `tools.listChanged: true` to the capabilities once tool handlers exist (1 test; avoidable by declaring `listChanged: false`); (3) ledger's layering test names only the 1.x package (1 test); (4) a unit test checks `instanceof McpError` of the 1.x package (1 test). Tools, prompts, resources, stdio end-to-end, the `Transport` seam and the in-memory test transports all worked.

## Decision
adr's and issues' MCP servers move to @modelcontextprotocol/server 2.4.0, pinned to an exact version (the first release with the extension, and old enough for pnpm's release-age guard), and serve their skill through the SDK's `SkillCatalog`.

- ledger's `serveMcp` builds the server from `McpServer` and serves stdio with `serveStdio`, so one factory answers both protocol eras (2025-11-25 and 2026-07-28). adr and issues keep calling `serveMcp`; neither imports the SDK.
- `McpServerSpec` gets an optional `skills` list. ledger builds one `SkillCatalog` from it, from the same string `init` writes (`skillText`), so the served SKILL.md and the written one cannot differ, and attaches it. Each server's instructions name the skill and its URI (`skill://adr/SKILL.md`), for clients without the extension.
- The skill's version is its server's version: the server info (`serverInfo.name` and `version`) names the tool and the pinned version.
- Cache hints on the skills answers are `ttlMs` 300000 and scope `public`: the text is the same for every caller and holds no data.
- A missing resource answers -32602, as the 2.x SDK does on every revision; -32002 is no longer emitted. `tools.listChanged` stays false, as before.
- The exact pin moves to 2.5.0 in a later change, once that release passes pnpm's release-age window (an issue tracks it); pnpm's `minimumReleaseAgeExclude` is not used.
- The 1.x SDK stays a dev dependency of the tests as the 2025-era client probe.
- `init --setup` and `init --skill` keep writing the files for every harness. Stopping the file for a harness that loads served skills waits for harness detection (?75) and for client support that is cited.

Options considered:
1. Serve by hand on 1.32.2: declare the capability and answer skills/list, skills/get and the skill:// resources ourselves. No dependency change, but ark would own an extension that the SDK maintains elsewhere, including its digests, size and frontmatter rules, and it would speak only the 2025 era. Kept as the fallback if the experimental attach API breaks.
2. Move only part of the servers: not possible, since all servers share ledger's `serveMcp`.
3. Move to 2.4.0 and use `SkillCatalog` (chosen). The measured change is one file of logic plus eleven test expectations.
4. Publish the skill as an MCP prompt or resource on 1.x: no client loads these by itself, so agents would never read it (kiro-remote ADR m58zvahh, option 4).

## Scope
packages/ledger/src/mcp/**, packages/adr/src/mcp/**, packages/issues/src/mcp/**, the MCP SDK dependency in packages/ledger/package.json, and how adr and issues publish their skill.

## Consequences
Easier: a client that supports the extension (Claude Code today) gets the skill of exactly the version it started, with no file to keep in step; a new member that serves a skill adds one entry to its spec; the SDK owns the extension's digests, sizes, frontmatter checks and both protocol eras.

Harder: the SDK's `attach` is experimental, so the version is pinned exactly and each upgrade is reviewed. The dependency grows by @modelcontextprotocol/server and its zod 4, OpenTelemetry API and core packages. A missing resource answers -32602 instead of -32002, which a client that matched on -32002 must also accept (the 2026-07-28 spec asks clients to accept both). The files stay for Kiro and Claude Desktop, so the drift problem remains for them; doctor reports a copy that differs from the served one.

Risk: the extension is Beta in the ext-skills repository while SEP-2640 is Final; a breaking change in the wire format would arrive with an SDK release, not silently.
