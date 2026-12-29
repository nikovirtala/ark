# Draw a new event id when an event's file name is taken

## Summary
ledger names an event file `<stamp>-<last four characters of the event id>-<type>.yaml`, with a stamp of one second. Two events of one subject with the same type, written in the same second and with the same four characters, get the same name, and the second write stops with `event-exists` instead of drawing another id. In 0.12.0 as in the workspace build.

## Steps to reproduce
1. In a copy of the workspace build, make every event id end in `0000` (scripts/parity/build-copy.mjs, `change("ledger", <the return of createUlidFactory>, ...)`), as done for the comparison's review in the pull request that adds observe.test.mjs.
2. Run the comparison's write cases on the fixture against 0.12.0.
3. 86 of 1023 runs differ. The candidate exits 2 for every command that writes two events of one type for one subject in one go: `issues new` with two links, `issues start`, `adr accept`, `issues scope`, `adr scope`, and the hooks commands.

## Expected
The write draws another event id and writes under a free name, or the file name carries enough of the id that two events of one second can't share it.

## Actual
`issues: error: event file already exists: docs/issues/events/<id>/<stamp>-<tail>-linked.yaml` (code `event-exists`), exit 2. Without forcing, the tails are random: within one millisecond the monotonic ULID makes them differ, so a clash needs two such events in the same second but different milliseconds and four equal characters, about 1 in 32^4 ≈ 1 in a million per pair. Not seen in practice.

## Done when
Two events of one subject and type in one second with the same last four characters of their ids are both written, shown by a ledger test that forces the ids, and the comparison with 0.12.0 accepts the case or the difference is allowed with a reason.
