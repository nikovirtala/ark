# ark-package/1.2 Compare the servers and the refusals with 0.12.0

## Goal
The comparison also covers both MCP servers, and everything that an agent is refused.

## Notes
Extends 1.1. Touches `scripts/parity/` only.

- Compares `tools/list` with every policy on and off, prompts, resources, skills, instructions, and calls to every tool.
- Runs the refusals with `ARK_AGENT` set, on the CLI and over MCP: accept and close under each value of `accept_requires_human`, `mcp_can_decide`, `mcp_can_close` and `close_requires_human`; tools that aren't listed; another person's proposal; rescoping an accepted decision over MCP. This is how "an agent can't get past a policy" is checked in every later task (ARK-6, ARK-14 to ARK-17, ARK-48).

## Done when
- CI runs it, and it reports no difference on `main`
- A test takes one policy check out of a build and the comparison fails, naming the refusal
- Every reason that the two servers give for a tool they don't list is covered, checked against the code's list
