# 5.18 Drill a bad release through the breaker

## Goal
A deliberately bad release on next trips the breaker, latest moves back by itself, and the line stays frozen until Niko runs deploy unfreeze.

## Notes
docs/05-factory-v1.md, Circuit breaker and rollback. Depends on draft's 5.14. Only Niko unfreezes.

## Done when
- The drill's run events show the trip, the rollback and the unfreeze, and draft's decision lane showed the trip until the unfreeze.
