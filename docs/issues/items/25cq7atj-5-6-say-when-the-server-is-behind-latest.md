# ark-package/5.6 Say when the server is behind latest

## Goal
At start the server compares its version with npm's `latest`, and says so in its answers when it is behind.

## Notes
docs/design/ark-move.md, "The channels come first". ARK-43, ADR-0029. Touches `packages/ark/src/mcp/` only.

- It is part of the text of a tool's answer and never of the document, which stays the CLI's (ADR-0012).
- A version ahead of `latest`, as in the ring, says nothing.
- An exact pin is a choice, so the line then says which version is newer and not that something is wrong.

## Done when
- Tests with a registry on this machine: behind, equal, ahead, no answer, and a wrong answer
- The first tool call never waits for the registry
- Offline, the server starts and says nothing
- Nothing is sent but the request for the package
