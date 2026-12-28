# ark-package/2.3 Take a deployment patch through both channels

## Goal
`@nikovirtala/deployment` gets a patch release that goes to `next`, to `latest`, back, and forward again.

## Notes
docs/design/ark-move.md, "Version and release". ARK-43. Its dependencies were updated on 2 and 23 December 2026 and never released, so there is something to release. Both users of it (kiro-remote's `pipeline` and `cdk` packages) have a lockfile, so nothing changes for them.

The owner's part: a second trusted publisher for `promote.yml` on npm, merging the version pull request, and three runs of `promote.yml`. The pull request gives every step with what to see.

## Done when
- A changeset for `@nikovirtala/deployment`, and no other package in the release
- The pull request lists the owner's steps in full
- After them, the four outputs of `npm view @nikovirtala/deployment dist-tags` are on this issue
