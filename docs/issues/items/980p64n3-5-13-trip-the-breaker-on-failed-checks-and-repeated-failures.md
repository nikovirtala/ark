# 5.13 Trip the breaker on failed checks and repeated failures

## Goal
A failed replay, contract or compatibility check, or the sweep finding one tool failing in two sessions, sets the freeze; the freeze stops dispatch, approvals and promotion, and running sessions on the bad version are warned.

## Notes
docs/05-factory-v1.md, Circuit breaker. Depends on kiro-remote's 1.10 (the sweep). Triage reads failed checks from the deployment feed.

## Done when
- A test per trigger sets the freeze with its causes.
- A frozen line dispatches nothing, approves nothing and promotes nothing.
