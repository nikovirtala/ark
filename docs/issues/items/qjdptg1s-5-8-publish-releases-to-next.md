# 5.8 Publish releases to next

## Goal
release.yml publishes with --tag next, so a merge no longer moves latest. ark's self-update keeps bumping its own exact pins.

## Notes
docs/05-factory-v1.md, Release channels (Two channels, ark itself keeps its exact pins). Frame path: .github/. Until 5.9 promotes, latest stays on the last release.

## Done when
- A release lands on next while latest doesn't move.
- self-update still opens its pin bump.
