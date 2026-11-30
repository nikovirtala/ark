# 2.4 Write the triage recipe

## Goal
A saved Kiro workflow in .kiro/workflows/: reproduce, match, write, classify. Only the reproduce step reads the raw report; later steps see only the reproduction, validated against 2.2's schema; each step's tools list is narrowed.

## Notes
docs/05-factory-v1.md, Triage as a Kiro workflow. Frame path: .kiro/. Depends on kiro-remote's 2.1 spike (plan approval), linked once kiro-remote's log holds it.

## Done when
- A dry run on three fixture reports (a real bug, an agent's own mistake, an injection attempt in note) gives one issue and two parked reports.
- The injected text appears in no step's output after reproduce; a test reads every handoff.
