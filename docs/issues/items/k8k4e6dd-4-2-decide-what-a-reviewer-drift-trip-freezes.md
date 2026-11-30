# 4.2 Decide what a reviewer-drift trip freezes

## Goal
Choose what a reviewer-drift trip freezes, since drift belongs to no package and the freeze is per package.

## Notes
docs/05-factory-v1.md, Open decisions (what a drift trip freezes). Niko's lean: freeze only the App's approvals, and hold promotion of anything the App approved since the first reverted pull request. Open: approvals that already reached latest; whether routine dispatch pauses while approvals are frozen.

## Done when
- The design's Decisions table has the row with its tripwire, and both open points answered.
