# Merging main into a branch still stops on index.md with the merge driver

## Goal
A clone with the index merge driver from ?89 (yzeb0ghr) still stops on a log's `index.md` when main, with log writes the branch lacks, is merged into the branch (`git merge main`, `git pull --no-rebase`, and their `--squash` forms). Rebasing, and merging the branch into main, already go through.

## Notes
Evidence: a merge commit and a squash commit number such a merge differently, and git calls the driver the same way for both. Before the merge is done, git writes nothing that tells them apart: in builtin/merge.c, `SQUASH_MSG` is written in `finish()` after the merge and `MERGE_HEAD`/`MERGE_MODE` only for a real merge, after it. The command line doesn't tell them apart either: reading it with `ps` gave a wrong index for `branch.topic.mergeOptions = --squash`, `--squ`, `-m 'not a --squash merge'` and `--squash --no-squash`. So the driver leaves the text merge (packages/ledger/src/surfaces/tool-index-merge.ts; test packages/issues/src/merge-driver.merge-main.test.ts). A fix needs a signal git gives the driver, or a way to render one index that fits both commits.

## Done when
- Merging main into a branch whose only conflict is a log's `index.md` completes with `<tool> index --check` passing at the resulting commit, for both a merge and a squash merge, or this issue records why git offers no way to tell them apart.
- No case renders an index numbered for the other kind of merge.
