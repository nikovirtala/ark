# Read an issue's own links through the graph in its invariants and its source check

## Goal
After ark-package/1.5, `relate`, the projection, the views and the link plans read ledger's graph, but two places still read links another way: `invariants` (`issue/self-reference`) reads `IssueState.links`, which `reduce` keeps and `@nikovirtala/issues/kind` exports as `IssueState` and `IssueLink`, and `referencedSources` in `verify.ts` scans `opened.parent`, `closed.of` and `linked` events for source names (it also counts a link that was later removed). ledger reports a link of a record to itself as the problem `self`.

## Done when
- `issue/self-reference` for a link comes from the graph's `self` problem, with the same message and event, or the issue says why `invariants` must stay on the state
- `referencedSources` is decided: kept for the links ever stated, or read from the graph with the change in `sources/not-fetched` shown to the parity comparison
- If `IssueState.links` goes, 3.6 (one package, no public `/kind`) is when
