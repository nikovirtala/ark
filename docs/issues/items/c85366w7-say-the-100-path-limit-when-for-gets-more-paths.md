# Say the 100-path limit when for gets more paths

## Goal
`adr for` and `issues for` tell a caller who passes more than 100 paths that the limit is 100, instead of calling the 101st path an unexpected argument.

## Notes
Found in ark-package/3.3 (pull request #189) by its review; older than the move. Both commands declare `positionals: { min: 1, max: 100, names: ["path"] }` (packages/ark/src/kinds/adr/cli/for.ts and packages/ark/src/kinds/issues/cli/for.ts, line 14), and packages/ledger/src/cli/run.ts (the positionals check, near line 299) answers a 101st path with `unexpected argument "<path>"; usage: adr for <path>…`, without naming the cap. The MCP tools refuse the same input with `maxItems: 100`. Callers often pass file lists from git or a shell glob, for example 150 moved files, so the message should say what is wrong; or the cap should go.

## Done when
- `adr for` and `issues for` with 101 paths fail with a message that names the limit of 100 (or accept them)
- A test shows the message for both commands
