# 5.15 Close an issue when its fix is on latest

## Goal
An issue that ships code closes when the release carrying its fix reaches latest, with that promotion as its cause; test-only and internal changes close at merge.

## Notes
docs/05-factory-v1.md, Two intakes, one line (Done).

## Done when
- A fixture promotion closes its issue with the release as its cause.
- A test-only change closes at merge.
