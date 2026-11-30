# 3.5 Check that reproductions and tests are never weakened

## Goal
Invariant checks in check: the reproduction under repro/ matches the issue's byte for byte and no pull request changes or deletes a file there; the test count per package doesn't fall and no skip is added.

## Notes
docs/05-factory-v1.md, Required checks (invariant checks). Frame path.

## Done when
- A test pull request for each condition fails with the check's message.
- A failed invariant check is reported as one, apart from author checks.
