# ark-package/7 Declare the write verbs

## Goal
Each kind declares its write verbs, and the CLI commands and MCP tools are generated from the declarations. This is what makes the next kind cheap.

## Done when
- `--help` of every write command and `tools/list` of every write tool are the same as 0.1's, byte for byte, and the write tests pass unchanged
- A kind that exists only in a test gets its commands and tools from its declaration alone, and adds no read tool
- A release with this is on `latest`
