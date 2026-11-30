# 3.6 Check the papercut limits and what a fix may touch

## Goal
Invariant checks: the diff stays within the papercut limits from factory.toml; no new dependency, install script, or network or filesystem access; no change to the report tool, the intake, triage, the reviewer or the checks.

## Notes
docs/05-factory-v1.md, Required checks (invariant checks). Frame path.

## Done when
- A test pull request for each condition fails with the check's message, and one within every limit passes.
