# ark-package/2.4 Decide when ark's own pins move with two channels

## Goal
A decision says which release ark's own agents run, now that a published version isn't yet a promoted one.

## Notes
ADR-0017 has the release workflow bump ark's own pins when a release is published. With ADR-0029 that is a version nobody has promoted, and the pin decides what ark's own agents run. The two ways: the pull request that bumps the pin opens after a promotion, or it opens as today and waits for one. Bring both to the owner with a recommendation, and write the decision with `adr new`. It changes nothing until 6.14: until then no release has a new adr or issues for the job to find.

## Done when
- A proposed decision that refines ADR-0017, or a note on ADR-0017 if nothing changes, in a pull request
- The owner has accepted it
