# ark-package/3.2 Move adr into packages/ark

## Goal
`packages/adr` becomes `packages/ark`, with adr's sources under `src/kinds/adr`. Files move and paths change, and nothing else does.

## Notes
docs/design/ark-package.md, "Package and repository". ARK-27, ADR-0034, ADR-0036.

- `@nikovirtala/ark` is `private: true` at 0.0.0 until 6.3. For now it keeps adr's binary and its two library exports, because issues' tests and its list of kinds import them. 3.4 takes them away. From here on issues can't be published from `main`.
- Scopes: after `git mv`, `adr scope --follow-renames` and `issues scope --follow-renames` rewrite them in the same pull request. Tried on a copy on 28 December 2026: both logs verify afterwards. Where a scope has a wildcard over packages (ADR-0012, ADR-0018, ADR-0022, ADR-0036, issue ?71), it adds single files, tests included. Replace those with one glob, such as `packages/ark/src/kinds/*/mcp/**`.
- adr's README and CHANGELOG go beside its sources, and a short `packages/adr/README.md` stays that points there: the published 0.12.0 writes links to `packages/adr#agent-setup` into configs and hook scripts.
- `scripts/test-inputs.txt` names packages by folder, and `pnpm lint` fails when one is gone.
- ?89 is in progress, so its globs must match files too.
- The workspace root is also named `ark`. `--filter '!ark'` still leaves out only the root, checked with pnpm 12.30.1.
- Runs alone: no other task that touches `packages/adr` is open at the same time.

## Done when
- `git diff -M --stat origin/main` shows renames, and the pull request lists every file that is more than a rename with the reason
- adr's tests pass with only paths and package names changed
- The comparison of 1.1 finds no difference
- `adr verify` and `issues verify` pass, and no accepted decision's scope covers less code than before
- A test fails when `packages/ark` depends on `@nikovirtala/deployment` or the other way round
