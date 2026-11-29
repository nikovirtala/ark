# A clone set up as CONTRIBUTING.md says has no git hooks

## Summary
CONTRIBUTING.md says to run `pnpm install`. Its `prepare` runs `scripts/git-hooks.mjs install --if-built`, which skips a fresh clone because nothing is built yet, and `pnpm check` builds but installs nothing. So a clone set up exactly as documented has no adr or issues hooks, no commitlint on commit-msg and no index merge drivers. The only place that says to run `pnpm git-hooks install` after building is ADR rg1aka5e.

## Steps to reproduce
1. Clone ark fresh, then `pnpm install` and `pnpm check`, as CONTRIBUTING.md says.
2. `ls .git/hooks` and `git config --get-regexp "^merge\."`.

## Expected
The four hooks and both merge drivers are installed, and a commit body line over 100 characters is refused at commit time.

## Actual
No hooks and no merge drivers. Two index.md conflicts in a rebase stopped instead of resolving, and long commit bodies were refused only in CI (2026-11-29).

## Done when
- After a fresh clone, `pnpm install` then `pnpm check` leaves the hooks and both merge drivers installed, with no other step.
- CONTRIBUTING.md and AGENTS.md describe that path, and a test runs it on a fresh clone.
