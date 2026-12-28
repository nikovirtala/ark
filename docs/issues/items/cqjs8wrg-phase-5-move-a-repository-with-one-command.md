# ark-package/5 Move a repository with one command

## Goal
`ark init`, `ark doctor` and `ark hooks install` take a repository and its clones over.

## Done when
- On copies of draft and kiro-remote at a pinned commit, `ark init` gives what the design's worked example expects, a second run changes nothing, and `git diff --stat` over `docs/adr` and `docs/issues` is empty
- A clone with the old hooks moves at its next session start, and a second start changes nothing
