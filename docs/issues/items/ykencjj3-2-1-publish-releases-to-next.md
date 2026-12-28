# ark-package/2.1 Publish releases to next

## Goal
`release.yml` publishes with the dist-tag `next`, so a merge no longer moves `latest`.

## Notes
docs/design/ark-move.md, "Version and release". ARK-43, ADR-0029. Touches `.github/workflows/release.yml`, `RELEASING.md`, a script with its test.

- The tag is fixed in Changesets' publish plan, and the pinned action can't set it. `changesets/action/select-mode` 2.2.0 runs `changeset publish-plan` with no `--tag`, and `changeset publish` 3.2.0 refuses `--tag` when it publishes from a pack folder, as our `publish` job does. The CLI's own `publish-plan --tag next` works, so the plan has to be made or changed before `pack`. Check this again in the source of the versions pinned when the work starts.
- `release.yml` keeps its name, since npm's trusted publisher is bound to it, and gains no permission.
- Where ADR-0029 and `RELEASING.md` disagree, the page changes.

## Done when
- A test runs the workflow's plan, pack and publish steps against a registry on this machine (`packages/ledger/src/testing/local-registry.ts` is a start): the new version is on `next` and `latest` hasn't moved
- The same test fails when the tag is left out
- `RELEASING.md` describes the two channels and has no step that is no longer true
