# 3.12 Choose drift candidates from standing by scope

## Goal
The drift pass judges only the standing whose scope globs the diff touches and the docs that cite them, and records each finding as a contradicted or stale fact.

## Notes
docs/05-factory-v1.md, Drift, deterministic first. Depends on draft's 3.11 (the importer). Lives where 0.2 decides.

## Done when
- A fixture diff selects the two docs whose scope it touches and no other.
- A finding is a fact with the standing's address as its cause.
