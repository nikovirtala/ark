# 5.6 Check mixed versions on one scratch log

## Goal
The previous latest and the new version write one scratch log side by side, then the new version alone, then the old alone; each stage folds and verifies clean.

## Notes
docs/05-factory-v1.md, Promotion step 4 and Event format compatibility.

## Done when
- Passes on the current release.
- A fixture version that writes a type its predecessor can't read fails it.
