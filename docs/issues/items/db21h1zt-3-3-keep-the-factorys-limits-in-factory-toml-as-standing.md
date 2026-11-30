# 3.3 Keep the factory's limits in factory.toml as standing

## Goal
factory.toml at ark's root holds every limit the checks, queue and bake read, each value with its decision, tripwire, scope and rung, and a reader the checks use. Two fitness checks: a value nothing reads is unread, a check that never fires is silent.

## Notes
docs/05-factory-v1.md, Required checks (factory.toml) and the Decisions table for the starting values. Frame path.

## Done when
- Tests: a value without its decision fails; a value no check reads is reported unread.
- factory.toml holds the Decisions table's numbers.
