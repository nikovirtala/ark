# ark-package/7.5 Show that a new kind is only a declaration

## Goal
The hand-written registration is gone, and an example kind proves the goal of the design.

## Notes
docs/design/ark-package.md, the goal and the worked example "The plan kind is added". ARK-4, ARK-5, ARK-11, ARK-12, ARK-20. Touches `packages/ark/src/{verbs,mcp}/`, a test kind, `ARCHITECTURE.md`, `.changeset/`.

## Done when
- A test kind with two write verbs, a filter, a relation and a ref form gets its commands, tools and shared reads, with changes only in its own directory and the list of kinds, and no read tool is added
- `ARCHITECTURE.md` says how to add a kind
- A changeset names both kinds
