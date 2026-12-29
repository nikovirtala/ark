# Export the reasons that adr and issues give for tools they don't list

## Goal
adr (`DECISION_TOOLS` in packages/adr/src/mcp/policy.ts) and issues (`CLOSE_TOOL` and `REOPEN_REASON` in packages/issues/src/mcp/policy.ts, and the `unavailable` record in packages/issues/src/mcp/server.ts) make the reasons that a call of a tool that isn't listed gets (`<name> is not available: <reason>`). Neither package exports them, and the built files have hashed names, so the test in scripts/parity/cases-mcp.test.mjs that checks every reason is covered reads the TypeScript source with patterns, and a second test counts the lines of the two server.ts files that mention `unavailable`, so that a new way to make a reason fails it. A list that the packages export would let the test read the code's own list. Found by ark-package/1.2.

## Done when
- adr and issues each export the names of the tools they give a reason for, and the reason of each for a given config (or the function that makes them)
- The test in scripts/parity/cases-mcp.test.mjs reads those instead of the source, and the line-counting test is gone
