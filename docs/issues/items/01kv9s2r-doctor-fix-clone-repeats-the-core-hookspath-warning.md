# doctor --fix-clone repeats the core.hooksPath warning

## Summary
With `core.hooksPath` set, `adr doctor --fix-clone` prints `could not install git hooks: core.hooksPath is set…` four times in a row.

## Steps to reproduce
1. In longplay (`core.hooksPath = .githooks`), run `adr doctor --fix-clone` with adr 0.10.0.

## Expected
The warning once, with what to do (`adr hooks print`).

## Actual
The same line four times.

## Done when
- The case above prints the warning once; a test covers it.
