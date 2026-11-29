# Flag a proposal that supersedes a decision with globs but drops them

## Summary
A proposed decision that declares `--supersedes` can carry no scope globs, or fewer than its predecessor, and neither `adr verify` nor CI says so. Once a person accepts it, the predecessor stops governing its files and nothing takes them over, so `adr for` on those files goes silent.

## Steps to reproduce
1. In a log with an accepted decision A that has scope globs (in ark, ADR-0010 btjpf9g1: packages/ledger/src/log-index/**, packages/ledger/src/fold/numbering.ts, packages/adr/src/log-index.ts, packages/adr/src/cli/index-command.ts, docs/adr/index.md, docs/adr/adr.toml).
2. Propose B with `adr new <title> --supersedes <A> --section scope=…`, without running `adr scope B --add`.
3. Run `adr show B` and `adr verify`.

This happened with f8nt1znv in the pull request for ?89 (yzeb0ghr): `adr show f8nt1znv` printed "Applies to: no globs recorded", and verify reported nothing.

## Expected
`adr verify` (or `adr new --supersedes` and `adr accept`) reports a proposal that supersedes a decision with globs while it has none, and names each glob of the predecessor that the proposal drops, with the `adr scope <id> --add` command that fixes it.

## Actual
`adr show` notes the missing globs, but `adr verify` prints "No findings" and CI passes; accepting the proposal would leave the predecessor's files without a governing decision.

## Done when
- verify reports a proposed or accepted decision that supersedes one with globs while it has none, or that drops globs the predecessor has, as a finding with the fixing command.
- A test reproduces the f8nt1znv case: a superseding proposal with no globs is reported; one that keeps or widens the predecessor's globs isn't.
