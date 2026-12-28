# ark-package/3.1 Stop naming package paths in CI and scripts

## Goal
The scripts and workflows run the tools by name, and the check of ark's committed setup runs the pinned releases, so moving the files changes little in either.

## Notes
docs/design/ark-move.md, last paragraph of "Moving a repository over". Touches `scripts/` (`check-agent-setup.mjs`, `check-commit.sh`, `git-hooks.mjs`), `.github/workflows/{ci,release}.yml`.

- `check-agent-setup.mjs` runs `init --setup` of the releases in `[setup.pins]` through npx, not the workspace's. Tried on 28 December 2026: 0.12.0 reproduces the committed setup.
- Everything else that calls `node packages/adr/dist/cli.js` calls `pnpm exec adr`.
- The test matrix can split one package into shards. On 28 December 2026 issues took 5 min 15 s and adr 3 min 10 s, and one package would take the sum. The required checks `check` and `lint, build and verify` keep their names.

## Done when
- `grep -rn 'packages/adr\|packages/issues' scripts .github/workflows` finds only entries that list the packages themselves
- CI is green, with the job times before and after in the pull request
- The setup check still fails when a committed setup file is edited, shown by a test
