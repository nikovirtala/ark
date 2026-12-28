# ark-package/5.7 Rehearse the move on copies of real repositories

## Goal
A test takes draft and kiro-remote at a pinned commit through the whole move.

## Notes
docs/design/ark-move.md, "Worked examples". ARK-3, ARK-22, ARK-24, ARK-40, ARK-41, ARK-42. Both repositories are public. draft has its own `.githooks/ark.sh` and CI that call `node_modules/.bin/adr`, and both have the old packages as dependencies.

## Done when
- Both worked examples of the move design pass, with 0.12.0 in place of 0.10.0
- After `ark init`, and again after the swap of the dependencies, `git diff` over the logs is empty and `adr list` prints what 0.12.0 printed
- A second clone from before the move moves at its session start
- It runs in CI from the packed package
