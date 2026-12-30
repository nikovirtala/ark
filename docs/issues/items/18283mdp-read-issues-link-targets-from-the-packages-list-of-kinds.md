# Read issues' link targets from the package's list of kinds

## Goal
issues/link-kinds.ts names adr's kind and imports it, the one import ALLOWED_CROSS_KIND still lists. src/kinds.ts is the package's list of kinds now, but a kind may not import it (ADR-0036), so the link targets must reach issues as data from the list instead.

## Notes
Found in ark-package/3.6 (?138). The comments of link-kinds.ts and kind-boundaries.test.ts said 3.6 would make link-kinds.ts the list of kinds; ?138 builds the list for the server and the CLI and leaves this import as it was, since moving code and changing behaviour don't share a pull request (plan ground rule 1).

## Done when
- `kinds/issues/link-kinds.ts` imports no other kind, and ALLOWED_CROSS_KIND is empty
- adding a kind that issues can link to changes src/kinds.ts and that kind's folder, and no file of issues
