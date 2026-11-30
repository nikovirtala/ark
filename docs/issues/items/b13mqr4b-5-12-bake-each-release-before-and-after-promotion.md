# 5.12 Bake each release before and after promotion

## Goal
Before promotion: three clean canary runs and no reproducible report from the ring. After it: a watch over the first 20 real calls of the changed tools or 24 hours, whichever ends later, in which a reproducible report sets the freeze.

## Notes
docs/05-factory-v1.md, Promotion step 5. Depends on kiro-remote's 5.11 (the ring). The watch runs where 4.1 decides.

## Done when
- Fake-clock tests for each end of the watch.
- A reproducible report in the window sets the freeze and moves latest back.
