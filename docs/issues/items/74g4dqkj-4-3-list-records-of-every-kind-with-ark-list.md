# ark-package/4.3 List records of every kind with ark list

## Goal
`ark list` and `ark_list` list every kind, with the filters each kind declares.

## Notes
docs/design/ark-package.md, "Inputs and defaults" and the worked example "My open bugs". ARK-7, ARK-8, ARK-34, ARK-35, ARK-36, ARK-47. Touches `packages/ark/src/shared/{list,filters}.ts` and each kind's declaration of filters.

## Done when
- Each row of the worked example is a test, with the `--since` sentence below it
- The output says how many inactive matches each log left out
- A state that no chosen kind has, `state` with `include_inactive`, and a source nobody has are usage errors
- Two kinds that give one filter name different types fail a test
