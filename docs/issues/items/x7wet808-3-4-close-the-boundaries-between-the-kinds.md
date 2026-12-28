# ark-package/3.4 Close the boundaries between the kinds

## Goal
One test holds the rule of ADR-0036 for every kind, and the package exports only its binaries.

## Notes
docs/design/ark-package.md, "Package and repository". ARK-20, ADR-0036. Touches the isolation and layer tests under `packages/ark/src`, `package.json`, `tsdown.config.ts`.

- A kind module and what it imports reach no other kind, no CLI and no MCP code. The list of kinds is outside the kind modules.
- After the move the kinds import each other by relative paths. The rules in issues' `layers.test.ts` look for `@nikovirtala/adr` and would pass without checking anything, so they have to be rewritten and not only moved.
- `exports` holds only `./package.json`.

## Done when
- The test runs for every directory under `src/kinds`, and fails for a kind module that imports the other kind, a CLI module or an MCP module, each shown once
- Importing `@nikovirtala/ark` as a library fails
- Every rule that the old tests held is held by the new one, listed in the pull request
