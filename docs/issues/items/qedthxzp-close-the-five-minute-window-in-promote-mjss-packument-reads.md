# Close the five-minute window in promote.mjs's packument reads

## Goal
promote.mjs decides `version-exists` and `not-deprecated` from a packument that npm's CDN may serve five minutes old. Make those reads fresh, or say in the refusal that they can be that old.

## Notes
Found while settling the leftovers of #175 (?179). On 28 December 2026 `GET https://registry.npmjs.org/@changesets%2fcli` answered `cache-control: public, max-age=300` and `cf-cache-status: HIT` with an `age`, and the same HIT with the same age for requests with `cache-control: no-cache`, `pragma: no-cache` and `cache-control: max-age=0`. So the header that `readRegistry` sends (scripts/promote.mjs, `PACKUMENT_HEADERS`) isn't honoured by the edge. A request with a query string the edge hadn't seen (`?nocache=<n>`) answered MISS, which is a fresh answer, but nothing documents it. The dist-tags endpoint answers `cf-cache-status: DYNAMIC`, which is why latest and next are read from there. What could go wrong: a version deprecated or unpublished in the last five minutes is still promotable, in the `check` job and in the `move` job's read right before the move. Options: a nonce query string on the packument request (undocumented, may stop working), reading deprecations from `npm view` (the same CDN), or accepting the window and printing the packument's `age` header in the check output so a person can judge.

## Done when
The packument read either bypasses the cache with a way that a test and a note in scripts/promote.mjs show works, or the check output states how old the packument can be. The comment on PACKUMENT_HEADERS in scripts/promote.mjs is updated to match.
