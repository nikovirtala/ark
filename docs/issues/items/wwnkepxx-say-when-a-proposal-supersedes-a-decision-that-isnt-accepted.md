# Say when a proposal supersedes a decision that isn't accepted

## Summary
A proposal can declare that it supersedes a decision that is itself only proposed. Neither `adr new --supersedes` nor `adr verify` says anything, and `adr accept` then refuses the proposal. The person who is asked to accept it is the first to find out, after it has been reviewed and merged.

## Steps to reproduce
1. Propose A, and don't accept it.
2. Propose B with `adr new <title> --supersedes <A>`. It is written without a warning.
3. Run `adr verify`: no finding.
4. Run `adr accept <B>`: "superseded is not allowed while proposed [transition/illegal]".
5. Withdraw or reject A, and accept B again: still refused, because both states are terminal. B can never be accepted as written, except by accepting A first.

Seen with adr 0.12.0 in kiro-remote's pull request 76, where an agent proposed 4sy8sk3c to supersede an accepted decision (j9je733j) and a proposed one (55c7r1yh). The pull request told its owner to run the accept, and `pnpm check` with `adr verify` passed.

## Expected
`adr new --supersedes` and `adr_propose` refuse a target that isn't accepted, and say what to do instead: withdraw the older proposal, with a link between the two. Or, if replacing one proposal with another should be possible, accepting B withdraws A in the same write.

## Actual
The proposal is written, verify and CI pass, and the accept fails.

## Done when
- Proposing with `--supersedes` on a proposed, rejected or withdrawn decision is refused with the command that fixes it, or accepted by design with a rule for what the accept writes.
- `adr verify` reports a proposal in the log that `adr accept` would refuse for its `supersedes`.
- A test holds that a proposal that verify passes can be accepted.
