# ark-package/6.1 Check a release before it is promoted

## Goal
`promote.yml` runs the server three times the way an agent uses it, and lets the old and the new version write one log, before it moves `latest`.

## Notes
ARK-43, ADR-0029, ADR-0030 ("Prove it on promotion"); the factory design's promotion steps 2 and 4. Touches `scripts/promotion/` (new), `promote.yml`, `ci.yml`.

- Three runs against the exact version on `next`: start, list, read, write, verify, `issues_ready`. One that fails in three is a failure.
- Mixed versions on one log: both side by side, the new one alone, the old one alone again. Each stage folds and verifies clean. For ark's first release the old version is adr 0.12.0 with issues 0.12.0.

## Done when
- Both checks pass in CI on the packed package
- A build that writes an event type 0.12.0 can't read fails the second one
- A server that fails one call in three fails the first one
- `promote.yml` can't reach the step that moves the tag when either fails
