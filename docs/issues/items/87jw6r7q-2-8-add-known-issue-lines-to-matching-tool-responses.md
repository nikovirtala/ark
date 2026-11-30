# 2.8 Add known-issue lines to matching tool responses

## Goal
Each ark MCP server reads the known-issues list at start and adds the templated line, from its prompts file, to tool responses that match the issue's tool and argument shape.

## Notes
docs/05-factory-v1.md, Known issues travel back. Frame path: prompts files.

## Done when
- An MCP test: a matching call carries the line; a non-matching call doesn't.
- With the list unreachable, servers start, add no line and say nothing fails.
