# 1.5 Register the report tool in adr's and issues' servers

## Goal
adr and issues MCP servers list report, and their instructions say when to call it.

## Notes
docs/05-factory-v1.md, Detection and intake. Frame path: prompts files. A release publishes it; consumers get it with their next pin bump (1.8, 1.9).

## Done when
- Each server's tools/list includes report, and an MCP test calls it.
- Each server's instructions say when to call it, from its prompts file.
