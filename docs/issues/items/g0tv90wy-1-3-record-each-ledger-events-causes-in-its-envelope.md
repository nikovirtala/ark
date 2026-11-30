# 1.3 Record each ledger event's causes in its envelope

## Goal
Ledger's envelope gains the optional causes field: addresses of the events that led to this one. Writers accept causes, and verify checks each address is well-formed and that a ledger address exists.

## Notes
docs/05-factory-v1.md, One graph of the line. Frame path: the envelope schema. An added field is safe both ways (Event format compatibility).

## Done when
- A test round-trips an event with causes through write, read and fold.
- verify reports a malformed address and an unknown ledger address as findings.
- Events written before the change read unchanged.
