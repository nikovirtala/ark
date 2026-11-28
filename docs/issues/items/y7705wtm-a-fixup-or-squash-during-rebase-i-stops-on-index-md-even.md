# A fixup or squash during rebase -i stops on index.md even with the merge driver

## Goal
`git rebase -i --autosquash`, the step AGENTS.md asks for before review, still stops on a log's `index.md` when a `fixup!` or `squash!` commit's index conflicts, although the clone has the merge driver from ?89 (yzeb0ghr).

## Notes
Evidence: `identifyMerge` (packages/ledger/src/log-index/merge-sides.ts) accepts only `pick` and `reword` as the last line of `rebase-merge/done`; for `fixup` and `squash` it returns `the rebase step ... isn't a plain pick`, and the driver leaves git's text merge (unit test "gives up at a fixup step"). It does so on purpose: those steps amend HEAD, so the commit that results builds on HEAD's parent, not HEAD, and rendering with HEAD as the history could number differently from `<tool> index` there. Whether rendering with HEAD's parent as the history is exact for every log, and for chains of fixups, wasn't checked. Found while building ?89.

## Done when
- With the driver installed, `git rebase -i --autosquash` over a `fixup!` and a `squash!` commit whose only conflict is a log's `index.md` completes without stopping, and `<tool> index --check` passes at every resulting commit, for adr (with an acceptance) and issues.
- Where the driver can't be certain, it still leaves git's text merge.
