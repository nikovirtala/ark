# ark-package/4.4 Search every log with ark search

## Goal
`ark search` and `ark_search` rank all kinds together.

## Notes
docs/design/ark-package.md, "Inputs and defaults" and "Results". ARK-7, ARK-8, ARK-34, ARK-35, ARK-36. Touches `packages/ark/src/shared/search.ts`. The filters come from 4.3.

## Done when
- One query returns decisions and issues in one order by score, each with its score and excerpt under `match`
- Per kind, the hits and scores are those of `adr search` and `issues search`
- 10 results by default
