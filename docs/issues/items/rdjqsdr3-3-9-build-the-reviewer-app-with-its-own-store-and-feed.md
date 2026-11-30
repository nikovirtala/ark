# 3.9 Build the reviewer App with its own store and feed

## Goal
A GitHub App with its own identity, a store for rounds, the two-hour re-request and outstanding verdicts, and a feed written in the same transaction with causes. Shadow mode: it comments and never approves.

## Notes
docs/05-factory-v1.md, Fix and review (The reviewer, The App keeps its own state). Lives where 0.2 decides. Niko creates the App and installs it.

## Done when
- Feed contract tests a reader can pin.
- A fixture pull request walks requested, changes requested, approved in the store and on the feed.
- In shadow mode, a test shows the App never submits an approving review.
