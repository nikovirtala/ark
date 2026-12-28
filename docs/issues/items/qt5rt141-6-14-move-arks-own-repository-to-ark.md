# ark-package/6.14 Move ark's own repository to ark

## Goal
ark's agents, hooks and CI run the released ark, pinned to an exact version.

## Notes
docs/design/ark-move.md, end of "Moving a repository over". ADR-0017. Last, after the other repositories. Touches `docs/adr/adr.toml`, `docs/issues/issues.toml` (`[setup.pins]`), the generated setup, `scripts/{bump-ark-pins,check-agent-setup}.mjs`, `.github/workflows/release.yml`.

- The decision of 2.4 says when the pin moves.
- The check of the committed setup goes on running the pinned release's `init`, now ark's.

## Done when
- One `ark` entry per harness at an exact version, one registration in the hooks, and `ark doctor` exits 0
- The setup check passes and fails as before
- The pin bump works for `@nikovirtala/ark`, shown by its tests
- No script, workflow, setup file or README tells anyone to install the old packages
