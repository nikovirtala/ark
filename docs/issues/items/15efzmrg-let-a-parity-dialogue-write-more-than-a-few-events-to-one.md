# Let a parity dialogue write more than a few events to one record

## Goal
The runner matches the order of events that two runs wrote in one second by running the sides again until some run of each came out in the same order (`eventOrder` in scripts/parity/runner.mjs). The number of orders grows with the factorial of the events a record gets in that second, so the first draft of the MCP case that calls every write tool of issues on one issue (about 25 events) found no pair of runs in one order in 42 runs, and took 9 minutes 38 seconds. ark-package/1.2 keeps every dialogue to three events per record and two new records, and spreads the calls over the fixture's records, which hides the limit and makes each case say less than a real session does.

## Done when
- A dialogue that writes 25 events to one record compares in a few runs, by an order that doesn't grow with the number of events, or by a clock that moves on between two writes (waiting for the second to change, not for a time)
- cases-mcp.mjs can use one record for a whole sequence of calls, and the comment at the top of its write section is gone
