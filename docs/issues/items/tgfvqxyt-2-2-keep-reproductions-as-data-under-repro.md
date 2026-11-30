# 2.2 Keep reproductions as data under repro/

## Goal
A schema for repro/<issue>.json: the call, the version and the expected output, or for a breaker trip the check and its failing case. The bug template links it, and issues verify checks it.

## Notes
docs/05-factory-v1.md, Triage step by step (steps 1 and 3) and Required checks (the reproduction under repro/).

## Done when
- The schema validates a fixture call reproduction and a fixture check reproduction.
- issues verify reports a bug issue labelled as triaged that has no valid reproduction.
