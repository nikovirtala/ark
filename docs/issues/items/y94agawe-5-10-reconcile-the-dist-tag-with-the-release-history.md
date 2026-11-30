# 5.10 Reconcile the dist-tag with the Release history

## Goal
The Release kind in the run ledger, and a check that compares npm's dist-tag with it after every promotion and rollback and daily; a mismatch blocks promotion and is a health signal.

## Notes
docs/05-factory-v1.md, One source per question about a release.

## Done when
- A fixture mismatch blocks promotion and appears as a health signal.
