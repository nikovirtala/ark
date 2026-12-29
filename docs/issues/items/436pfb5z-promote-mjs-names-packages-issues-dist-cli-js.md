# promote.mjs names packages/issues/dist/cli.js

## Goal
scripts/promote.mjs runs the issues tool by name, so that moving the files of issues into one package changes nothing in it.

## Notes
`openIssues` in scripts/promote.mjs spawns `node packages/issues/dist/cli.js search` in the checkout it runs in. ark-package/3.1 (?133) left it because `packages/ledger/src/surfaces/promote.test.ts` (`workdir`) builds a stand-in at that path in a temporary directory with no node_modules, and ledger's tests can't change in that task (nothing under packages/*/src), and because #176 is changing promote.mjs. `pnpm exec issues` runs only where a workspace has the bin. The change needs the test to put its stand-in where a bin lookup finds it (node_modules/.bin/issues), and the workflow's checkout to have run `pnpm install` and `pnpm build`. Until then `grep -rn 'packages/adr\|packages/issues' scripts .github/workflows` lists this line.

## Done when
- promote.mjs finds the issues tool by name, in the checkout it runs in and in a directory that isn't the workspace
- the grep of ?133 finds nothing in scripts/promote.mjs
- promote.test.ts still passes, with its stand-in where the lookup finds it
