# 0.2 Decide where the reviewer App's store runs

## Goal
Choose where the reviewer App's store runs and its feed is served from, and the repository its code lives in.

## Notes
docs/05-factory-v1.md, Open decisions (the App's store) and Fix and review (The App keeps its own state). The design recommends next to kiro-remote, on the same AWS account and access rules. Blocks 3.9 and every task marked as living where this decides.

## Done when
- An accepted ADR names the account, the store, the feed's access rules and the repository of the App's code.
- Tasks recorded in ark for the App (3.9, 3.12, 3.14, 4.9, 6.2) are kept, or closed as obsolete with a relates-to link to their replacement in that repository.
