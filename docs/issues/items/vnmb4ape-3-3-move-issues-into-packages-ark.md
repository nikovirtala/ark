# ark-package/3.3 Move issues into packages/ark

## Goal
issues' sources move to `packages/ark/src/kinds/issues`, and `packages/issues` is gone.

## Notes
docs/design/ark-package.md, "Package and repository". ADR-0036. As 3.2, right after it, with nothing else open that touches `packages/issues`.

- `issues` joins the binaries, its package and TypeScript files merge into ark's, its README and CHANGELOG go beside its sources, and a short `packages/issues/README.md` stays, as in 3.2.
- The library exports stay for now, and so do the tests that check boundaries. 3.4 changes both.
- ADR-0034 and ADR-0035 have no scope yet. Give them one with `adr scope`.

## Done when
- As in 3.2: renames, tests, comparison and both logs
- The test job of ark takes no longer than issues' did, with the numbers in the pull request
