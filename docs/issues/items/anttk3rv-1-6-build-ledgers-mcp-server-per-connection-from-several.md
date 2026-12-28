# ark-package/1.6 Build ledger's MCP server per connection, from several specs

## Goal
`serveMcp` becomes a factory that takes the specs of several kinds, a repository, a person and a fallback agent name, and builds one server. stdio is one caller of it.

## Notes
docs/design/ark-package.md, "Two ways to deliver the server". ARK-31, ARK-30, ARK-29. Touches `packages/ledger/src/mcp/`, `packages/adr/src/mcp/{server,tools}.ts`, `packages/issues/src/mcp/{server,tools}.ts`. It shares no file with 1.3 to 1.5 except ledger's README, in another section.

- Today `serveMcp` takes one spec, checks that every name starts with that spec's name, and hands `process.env` to `mcpAttribution`. The person and the fallback name come from the caller instead, and `adr mcp` and `issues mcp` pass what they read from the environment.
- Calls through one server still run one at a time. Two servers in one process don't share a queue or a git operation.
- The SDK's `createMcpHandler` builds a server per request, as kiro-remote's `packages/mcp/src/http-transport.ts` does.

## Done when
- A test mounts one server from two example specs in the SDK's HTTP handler and over stdio: same tools, prompts, resources, skills and server version
- Two connections with different people, writing at the same time in one process, record each write under the right one
- A write from a client that sends no name is recorded under the caller's fallback name
- With `ARK_AGENT` and `ARK_ON_BEHALF_OF` set to something else in the process, the server records the person and name it was given. Git still gets the environment it needs to run
- Two specs that claim one name are refused at start
- The MCP tests of adr and issues pass unchanged
