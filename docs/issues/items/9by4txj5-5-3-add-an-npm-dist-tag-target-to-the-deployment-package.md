# 5.3 Add an npm dist-tag target to the deployment package

## Goal
The deployment package's npm target: publish to next, promote, roll back and signals, with a freeze per package where a ledger freeze covers every package, and run events that name a failed check, the version and the failing case.

## Notes
docs/05-factory-v1.md, Generality (Delivery is an adapter) and Open decisions; docs/04-deployment-v1.md lists the npm target as later work and has Q3 on several environments.

## Done when
- Target tests against a fake registry for each operation.
- Property tests: an issues freeze doesn't stop adr; a ledger freeze stops all.
- A failed check's run event carries the check, version and case as ids and names.
