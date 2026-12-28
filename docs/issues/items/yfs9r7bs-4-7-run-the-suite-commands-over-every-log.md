# ark-package/4.7 Run the suite commands over every log

## Goal
`ark verify`, `index`, `sources`, `hooks run` and `hooks trailers` work on every log at once.

## Notes
docs/design/ark-package.md, "Suite commands". ARK-25, ARK-38. Touches `packages/ark/src/suite/` (new). `init`, `doctor` and `hooks install` are phase 5.

## Done when
- `ark verify` reports both logs in one report, applies each log's `fail_on`, and exits 1 if either fails
- Through a kind each command does what it does today: the comparison finds no difference
- A log that only `--root` finds is named with the config that makes the suite commands and the server see it, and with that config they do
- `ark index --merge` and `--root` without a kind are usage errors
- A commit that stages events of both logs gets the trailers it gets today
