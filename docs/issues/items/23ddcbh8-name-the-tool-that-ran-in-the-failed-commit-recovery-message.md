# Name the tool that ran in the failed-commit recovery message

## Summary
When `git commit` fails during an issues write, the recovery message tells the person to commit "with the message adr prepared". issues prepared that message, not adr, so someone who uses only issues is pointed at a tool they may not have. Every ledger-based tool prints the same text, because the line lives in ledger's shared `CommitFailedError` (`packages/ledger/src/errors.ts`), which is meant to name no particular tool.

## Steps to reproduce
Seen on 2026-11-28 with ark's workspace build at `main` (issues 0.8.0, ledger 0.17.0), in a fresh worktree whose `node_modules` wasn't installed, so the pre-commit hook failed:

1. In a repository with an issue log, make `git commit` fail, for example with a pre-commit hook that exits 1.
2. Run `issues new "Some title" --no-edit --section goal=x --section done=y --commit`.

## Expected
The message names the tool that ran: "Fix what made git fail, then commit exactly these files with the message issues prepared:". adr's own writes keep saying adr.

## Actual
```text
issues: error: git commit failed (exit 1): ark hooks: 'adr' is registered for pre-commit but not installed; install it or run 'adr hooks uninstall'
…
The files are written and staged. Don't run the command again: …
Fix what made git fail, then commit exactly these files with the message adr prepared:
  git -C … commit --cleanup=whitespace -F …/ark/COMMIT_MSG --only -- …
```

The tests pin the wrong wording, so they pass: `packages/ledger/src/surfaces/commit-recovery.test.ts` (both variants of the line) and adr's `src/test-support/cli.ts`, which finds the command line by matching "the message adr prepared".

## Done when
- A failed commit in an issues write says the message is the one issues prepared, and one in an adr write says adr, in both the plain and the before-step variant of the line.
- A test fails when text that ledger prints for any tool names a specific tool, so this kind of slip can't come back in another message.
