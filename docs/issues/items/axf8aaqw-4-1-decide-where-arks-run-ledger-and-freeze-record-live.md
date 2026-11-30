# 4.1 Decide where ark's run ledger and freeze record live

## Goal
Choose where ark's run ledger and freeze record live, who reads the freeze record and who may set it.

## Notes
docs/05-factory-v1.md, Open decisions (ark's run ledger and freeze record). The design says before step 5; the plan moves it to Phase 4 because the reviewer-drift trigger (4.11) switches on in step 4 and sets the freeze.

## Done when
- An accepted ADR names the home, the readers, every setter (each may set and none may unfreeze) and the credentials deploy unfreeze uses on Niko's Mac.
- The design's Open decisions names Phase 4 for it.
