# ark-package/2 Release through next and latest

## Goal
The channels of ADR-0029, built and used once for real before ark needs them. The release that goes through them is a patch of `@nikovirtala/deployment`, which stays a package of its own and needs the channels anyway, so adr and issues don't have to be set up for a channel shortly before they end.

## Done when
- On npm, a patch of `@nikovirtala/deployment` was on `next` while `latest` stayed on the version before, then `promote.yml` moved `latest` to it, back, and forward again. `npm view @nikovirtala/deployment dist-tags` after each step is the evidence
- The trusted publisher of `promote.yml` may manage dist-tags and may not publish, and `release.yml`'s the other way round
