# 5.16 Write @latest MCP configs from init --setup

## Goal
init --setup writes npx -y --prefer-online @nikovirtala/<tool>@latest mcp; 03-setup's R4 changes; each server compares its version with latest at start and says so in its responses when it is behind. The cut-over.

## Notes
docs/05-factory-v1.md, Consumers pin the channel. Frame path: design docs and prompts files.

## Done when
- Setup fixtures write the @latest configs.
- A server behind latest says so in its tool responses.
- docs/03-setup-v1.md's R4 says what va08e4c3 decided.
