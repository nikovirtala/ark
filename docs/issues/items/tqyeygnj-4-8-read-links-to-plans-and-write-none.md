# ark-package/4.8 Read links to plans, and write none

## Goal
`plan:…` is a target that issues can read, one release before anything writes it.

## Notes
docs/design/ark-package.md, "Before a kind exists, its links must be readable". ARK-52, ARK-53, ARK-55, ARK-57, ARK-58, ADR-0030. Touches `packages/ark/src/kinds/issues/kind/{reduce,rules}.ts`, the relation declarations, both kinds' config checks.

- `part-of` and `relates-to` accept `plan:<id>`. Without a plan log the target can't be checked, and that is no finding.
- A later `linked` with the same target and relation replaces what the earlier one kept. Today `reduce` ignores it.
- `adr` and `plan` can't be names of sources, in either config. Today issues refuses `adr` and adr refuses neither.
- An issue whose parent is a plan is ready when it would be ready without one.

## Done when
- `verify`, `show`, `list` and `ready` on a log with the events of plan-kind's worked examples: exit 0, with the phase kept in the document
- A second link to another phase of the same plan replaces the first
- `link`, `new --parent` and their tools refuse a plan as a target
- The published 0.12.0 still reads everything this build writes
