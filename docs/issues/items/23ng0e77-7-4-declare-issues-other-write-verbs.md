# ark-package/7.4 Declare issues' other write verbs

## Goal
`open`, `update` and `close` are declared, and `reopen` and `work` for the CLI only.

## Notes
docs/design/ark-package.md, "Verbs". ARK-4, ARK-5, ARK-6, ARK-14, ARK-15, ARK-48. Touches `packages/ark/src/kinds/issues/` only.

## Done when
- As in 7.1 for each verb
- `issues_reopen` isn't listed, and a call gets the reason that the declaration names
- `close` is refused under each policy as before, on the CLI and over MCP
