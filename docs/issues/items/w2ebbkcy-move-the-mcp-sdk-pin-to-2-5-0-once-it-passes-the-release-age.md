# Move the MCP SDK pin to 2.5.0 once it passes the release-age window

## Goal
Move @modelcontextprotocol/server and client from 2.4.0 to 2.5.0, exact pins, with pnpm's minimumReleaseAge guard left on.

## Notes
2.5.0 was published on 8 December 2026. Nothing in its release notes is needed for the served skills (ADR afxyze6v), so the change stays on 2.4.0 until 2.5.0 is old enough for the guard. Its notes list a text block added to a tool result with structuredContent and no content, and stricter checks of x-mcp-header arguments; check the MCP end-to-end tests against both.

## Done when
- ledger pins @modelcontextprotocol/server 2.5.0, adr and issues pin @modelcontextprotocol/client 2.5.0, and pnpm install --frozen-lockfile works with no minimumReleaseAgeExclude.
- The MCP unit and end-to-end tests of ledger, adr and issues pass.
