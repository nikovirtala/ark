# Run the R11 setup fixtures against issues too

## Goal
`issues init --setup` is checked in the fixture repositories (SETUP_FIXTURES in ledger's testing entry) the way adr's is.

## Notes
Only adr runs them today (packages/adr/src/setup.fixtures.test.ts, from ?74). The check that nothing names an unused tool fails for issues as it is: issues' skill text names `adr:<id>` links. Decide whether the skill's mention is allowed or the check takes a per-tool allowance, and run the fixtures with a spawn of the built issues CLI.

## Done when
- packages/issues runs every fixture in SETUP_FIXTURES against its own build, with the same checks as adr.
- A fixture added to SETUP_FIXTURES runs in both packages without another change.
