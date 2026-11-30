# 4.9 Let the App approve per lane

## Goal
App approvals turn on per lane from factory.toml; three rounds without approval add the frame label; reviewer-filed issues are capped at 5 open per package.

## Notes
docs/05-factory-v1.md, Fix and review and the Decisions table (Concurrency and nits). Lanes ship closed; each opens at the step 4 gate. Lives where 0.2 decides.

## Done when
- Tests for a closed lane (comments only), an open lane (approves), the third round and the cap.
