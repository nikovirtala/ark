# Run ark's boundary test when a pull request changes only packages/deployment

## Goal
A pull request that changes only files under packages/deployment runs ark's test of ARK-27 (packages/ark/src/package-boundary.test.ts), which checks both directions.

## Notes
Found in ark-package/3.2 (pull request #187). The test sits in packages/ark and reads packages/deployment too; scripts/test-inputs.txt lists `packages/deployment/ ark`, so scripts/check-commit.sh runs it. CI's `select` job picks packages with pnpm's `...{./packages/**}[base]` filter, which doesn't read test-inputs.txt: a change only to packages/deployment/src selects deployment alone (checked: `pnpm --filter '...{./packages/**}[origin/main]' --filter '!ark' ls` on a branch that touches deployment only lists deployment). A new dependency changes pnpm-lock.yaml, which selects every package, so only a relative import into packages/ark goes untested until the push to main, which tests every package.

## Done when
- A pull request whose only change is a file under packages/deployment/src gets a test job for ark, or the ARK-27 test runs in deployment's own job
- The change is shown on a pull request that touches only packages/deployment
