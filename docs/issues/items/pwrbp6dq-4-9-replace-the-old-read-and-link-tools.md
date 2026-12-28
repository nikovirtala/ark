# ark-package/4.9 Replace the old read and link tools

## Goal
`ark mcp` drops the thirteen tools that the shared verbs replace and teaches the new ones, and `adr mcp` and `issues mcp` say where to go.

## Notes
docs/design/ark-package.md, "The MCP server", "Skills" and "Suite commands". ARK-6, ARK-11, ARK-12, ARK-19, ARK-39. Touches `packages/ark/src/mcp/`, each kind's tools and skill text.

- A call to an old name gets the usage error with the new name.
- Skills: a short `ark` skill for the shared verbs and refs, and adr's and issues' point to it for reading and linking.
- Prompts and resources keep their names. Their texts name the new tools.
- `skill-history.ts` needs no new hash, because 0.12.0's skill texts are listed already.

## Done when
- 26 tools with every policy on and 22 with `mcp_can_decide` off, both named in a test
- `ark adr mcp`, `ark issues mcp`, `adr mcp` and `issues mcp` exit 2 and name `ark mcp`
- Three skills, each at the server's version, and no skill, prompt, instruction or message names a tool that isn't there, checked by a test
- Write tools keep their names and input schemas, compared with 0.12.0
- The four worked examples that gate 4 names run in CI against the packed package
