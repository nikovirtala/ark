# A 2025-era client's name is lost behind createMcpHandler's stateless leg

## Goal
Over Streamable HTTP, a 2025-era client (`initialize`, then `tools/call`) is recorded under the fallback agent name, not its own. Decide how the hosted server learns the client's name in that era.

## Notes
Found in ?128 (ark-package/1.6). `createMcpHandler` with `legacy: 'stateless'` builds a fresh server for every request, so the server that answers `tools/call` never saw `initialize` and `server.getClientVersion()` is undefined: `McpContext.client` is `null` and `mcpAttribution` records the caller's fallback agent. A 2026-07-28 request names its client in its `_meta` envelope (`io.modelcontextprotocol/clientInfo`, a SHOULD) and gets its own name. Both are tested in packages/ledger/src/mcp/create.test.ts. Options: read the name from a header or the token, accept the fallback for the 2025 era, or serve it with `legacy: 'reject'`. ?113 lists 'who the person is' and says the client's name is the client's claim; this is the other half.

## Done when
- The hosted design (?113) says which agent name a write from a 2025-era client is recorded under, and why
- A test shows that behaviour over createMcpHandler
