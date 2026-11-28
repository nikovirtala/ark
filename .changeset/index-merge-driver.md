---
"@nikovirtala/adr": minor
"@nikovirtala/issues": minor
"@nikovirtala/ledger": minor
---

A rebase, merge or cherry-pick of branches that each wrote an adr or issues log no longer stops on the log's generated `index.md`. `adr index --merge` and `issues index --merge` are git's merge driver for it: they find the commits git is merging, merge the log's other files in memory and render the index for the commit that results. `init --setup` writes `<root>/index.md merge=<tool>-index` to `.gitattributes` for a log with `[log] index = "committed"` (`--no-gitattributes` skips it), `hooks install` and `doctor --fix-clone` set `merge.<tool>-index` in the clone's git config (`hooks uninstall` removes it), and `doctor` reports a clone without it. Where the driver is missing, or can't tell what git is merging (`rebase --apply`, `am -3`, a lone `git cherry-pick` before git 2.44, a description both branches changed), git stops as before. ledger adds `identifyMerge`, `mergeLog`, `runLogIndexMerge`, `installMergeDriver`, `uninstallMergeDriver`, `mergeDriverState` and `commitsIndex`, `overlayTree` takes `deleted`, and `ToolHooksJson` gains `mergeDriver`.
