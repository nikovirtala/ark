# ark-package/4.2 Show any record with ark show

## Goal
`ark show` and `ark_show` return `ark-record/v1`: one header for every kind, with links from both sides, and the kind's own document under `data`.

## Notes
docs/design/ark-package.md, "Shared verbs". ARK-7, ARK-8, ARK-51. Touches `packages/ark/src/shared/{record,show}.ts`.

- The header is `kind`, `id`, `display`, `title`, `state`, `scope`, `links` and `warning`. 4.3 to 4.5 use it, so its shape is settled here.
- The text leads with the state header, as today's reads do, so an agent still sees SUPERSEDED or DUPLICATE first.

## Done when
- A decision lists what implements it, with nothing written to its log
- `data` equals what `adr show --json` and `issues show --json` print for the same record
- Every option of the input table for `show`, on both surfaces
- The document over MCP is the one the CLI prints
