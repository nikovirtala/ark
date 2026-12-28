# ark-package/1.5 Read issues' links to decisions through ledger

## Goal
issues finds decisions, checks targets and shows references through the relation layer, and its library stops reading adr's kind.

## Notes
docs/design/ark-package.md, "Links" and "Package and repository". ARK-51, ARK-20 for the library modules. Touches `packages/issues/src/{log,sources,verify,views}.ts` and `kind/rules.ts`.

- Today `log.ts`, `sources.ts` and `verify.ts` import `@nikovirtala/adr/kind`. One new module names the kinds that issues can link to and hands them over. It becomes the package's list of kinds in 3.6.
- `kind/graph.ts` stays in issues: cycles, blocked and ready, open children, and the warning about a decision that isn't accepted.
- The order in which findings and refusals are checked is part of today's output, so it stays.
- This is the least certain task of the phase. If the relation layer can't give today's output without a special case for adr inside ledger, stop and report what doesn't fit, since the design would then be wrong.

## Done when
- The comparison of 1.1 finds no difference, the broken-links fixture included
- `grep` finds adr's kind imported in one module of `packages/issues/src`, tests aside
- ledger names neither adr nor issues in `src/relations/`, checked by a test
- No assertion of an existing test is changed
- `issues verify` and `issues list` on ark's log take no longer than before, with the numbers in the pull request
