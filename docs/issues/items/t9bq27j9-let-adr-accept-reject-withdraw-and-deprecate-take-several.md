# Let adr accept, reject, withdraw and deprecate take several decisions

## Problem
Accepting two related decisions takes two commands. In nikovirtala/blog, after a pull request proposed `qhzmab2r` and `gm6wg369` together, the natural `adr accept qhzmab2r gm6wg369` failed: `accept` takes exactly one decision (`positionals: { min: 1, max: 1 }` in `packages/adr/src/cli/accept.ts`). A person reviewing a design usually decides its ADRs as a batch, and agents hand over the command as one line. `reject`, `withdraw` and `deprecate` have the same limit.

## Proposal
`adr accept`, `reject`, `withdraw` and `deprecate` take one or more decisions: `adr accept qhzmab2r gm6wg369`.

- Every id is resolved and checked before any event is written: an unknown id, or a decision not in a state the command can move, fails the whole command and writes nothing.
- Each decision gets its own event and, with `auto_commit`, its own commit, in the order given, as running the command once per id would. The log and the history look the same either way.
- `-m` with several ids is refused, since one message can't describe several commits; `--copy-scope` and `--no-copy-scope` apply to each.
- `--json` returns one result per decision, in order.

## Alternatives
- A shell loop (`for id in …; do adr accept "$id"; done`): works today, but stops halfway on the first failure and isn't what a person reaches for.
- One commit for the whole batch: tidier history, but every other write is one event per commit, and a batch commit is harder to revert for one decision.

## Done when
- `adr accept a b` accepts both, with one event and one commit each, in order, as two separate runs would.
- `adr accept a nope` and `adr accept a b` where `b` is already accepted write nothing and name the id that failed.
- `reject`, `withdraw` and `deprecate` take several ids the same way.
- `-m` with more than one id is refused with a message that says why.
- `adr help accept` and the README show the plural form.
