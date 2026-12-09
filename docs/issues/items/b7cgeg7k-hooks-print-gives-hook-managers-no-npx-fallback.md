# hooks print gives hook managers no npx fallback

## Summary
`<tool> hooks print --manager lefthook|husky|pre-commit` prints commands that call `<tool>` directly, so a repository that runs the tools only through npx and uses a hook manager gets hooks that fail, the gap ?107 closed for ark's own shims.

## Steps to reproduce
1. In a repository with no node_modules and no tool on the PATH, run `issues hooks print --manager lefthook` and paste the output into lefthook.yml.
2. Run `git commit`.

## Expected
The printed command runs the version the repository pins through npx, as the shims do after #150.

## Actual
```text
issues hooks run pre-commit
```
Lefthook reports `issues: command not found`. `packages/ledger/src/hooks/snippets.ts` (`commandLine`, `hookSnippet`) writes `<tool> <argv>` with no lookup.

## Done when
- `hooks print` output for each manager runs the pinned version where the tool is neither in node_modules/.bin nor on the PATH, in the order the shims use.
- A test runs the printed commands in a repository with no node_modules and no tool on the PATH.
