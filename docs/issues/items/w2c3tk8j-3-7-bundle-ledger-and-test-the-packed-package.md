# ark-package/3.7 Bundle ledger, and test the packed package

## Goal
The tarball of `@nikovirtala/ark` works by itself: ledger is inside, and CI installs and runs it as a user would.

## Notes
docs/design/ark-package.md, "Package and repository". ARK-1 (the package; publishing it is 6.3). Touches `packages/ark/{package.json,tsdown.config.ts}`, one CI step.

- ledger's own dependencies (the MCP server SDK, ajv, smol-toml, yaml) become ark's, or are bundled too. Say which and why.
- The command line must still not load the MCP SDK for a command that doesn't need it.

## Done when
- CI packs ark, installs the tarball with npm in an empty repository outside the workspace, and runs the comparison of 1.1 and the server test of 3.6 from there
- The installed tree has no `@nikovirtala/ledger`
- The pull request gives the size of the tarball next to adr's and issues' 0.12.0
