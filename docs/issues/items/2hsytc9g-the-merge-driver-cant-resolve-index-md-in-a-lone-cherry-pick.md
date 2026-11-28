# The merge driver can't resolve index.md in a lone cherry-pick before git 2.44, or in rebase --apply and am -3

## Goal
On these operations a clone with the index merge driver from ?89 (yzeb0ghr) still stops on a log's `index.md`, as if it had no driver: a single `git cherry-pick` on git 2.32 to 2.43, `git rebase --apply`, and `git am -3`.

## Notes
Evidence (experiments on git 2.32.0, 2.43.0, 2.44.0 and 2.50.1, recorded in the pull request for ?89): a lone `git cherry-pick` leaves no sequencer state, so only git's `%Y` label names the commit, and git expands `%S %X %Y` only from 2.44. `rebase --apply` and `am -3` merge over a "constructed fake ancestor" built from the patch's blobs, so there is no base commit; `rebase-apply/original-commit` names the commit for `rebase --apply` only. The driver falls back (`identifyMerge` in packages/ledger/src/log-index/merge-sides.ts), which is safe but leaves the person to run `<tool> index`.

## Done when
- Each of the three operations either completes with `<tool> index --check` passing at the resulting commit, or the issue records why it can't be done with certainty and the driver's stderr line says what to run.
- No operation the driver can't identify gets a rendered index.
