# Our git hooks never run where core.hooksPath points at the repository's own hooks

## Summary
longplay's `pnpm install` sets `core.hooksPath` to `.githooks`, which only runs commitlint. `adr hooks install` and `issues hooks install` then refuse, so their pre-commit, commit-msg trailer and pre-push hooks never run there. The session-start hook runs `hooks install … || true`, so nobody is told.

## Steps to reproduce
1. Clone longplay and run `pnpm install`.
2. Start a Claude Code session, or run `adr hooks install`.

## Expected
Either the tools' hooks run alongside the repository's own, or the person is told once, with the lines to add to `.githooks`.

## Actual
`adr: error: core.hooksPath is set, so another tool manages git hooks; add the commands from 'adr hooks print --manager lefthook|husky|pre-commit'`. None of the three managers named is the one in use, and the session-start hook swallows the error.

## Done when
- `hooks print` has output for a plain hooks directory such as `.githooks`.
- The session-start hook and `doctor` say when the tools' hooks are not installed and why, instead of hiding it.
