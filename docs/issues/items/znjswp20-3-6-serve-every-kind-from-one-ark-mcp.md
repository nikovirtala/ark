# ark-package/3.6 Serve every kind from one ark mcp

## Goal
`ark mcp` serves the kinds the repository has, from one list of kinds, with today's tool names.

## Notes
docs/design/ark-package.md, "The MCP server" and "Policies". ARK-14, ARK-15, ARK-16, ARK-17, ARK-18, ARK-29, ARK-30, ARK-31, ARK-46 (the server's half), ARK-48. Touches `packages/ark/src/kinds.ts` and `packages/ark/src/mcp/` (new).

- A repository has a kind when it has the kind's config file or an event under its default root. That is read once, at start.
- With no kind, it exits 2 and names `ark adr init` and `ark issues init`.
- Listing conditions, call checks and the reasons for tools that aren't listed stay in each kind's surface module and move over as they are.
- `adr mcp` and `issues mcp` go on working until 4.9.

## Done when
- 32 tools with every policy on and 28 with `mcp_can_decide` off, over stdio and over the SDK's HTTP handler, with the same documents byte for byte
- A repository with only one log lists nothing of the other kind; one with a log and no config file keeps its tools
- Every refusal in the comparison of 1.2 is refused by `ark mcp` too, with the same reason, `issues_reopen` included
- With `mcp_can_close = false` or `close_requires_human = true`, an agent's close is refused on the CLI and over MCP, and `verify` reports one that got in
- A server mounted with a person and a name, in a process where `ARK_AGENT` and `ARK_ON_BEHALF_OF` say something else, records the ones it was given
