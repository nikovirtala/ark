# 5.7 Check the two-release rule on schema changes

## Goal
The reviewer checks the read first, write later rule mechanically against the schema diff, with the wait from factory.toml between the two releases.

## Notes
docs/05-factory-v1.md, Event format compatibility (Read first, write later). Frame path.

## Done when
- A pull request that writes a new event type its previous release can't read fails.
- One that writes it 7 days after the reading release reached latest passes.
