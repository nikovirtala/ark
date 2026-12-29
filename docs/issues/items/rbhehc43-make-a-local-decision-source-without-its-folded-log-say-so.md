# Make a local decision source without its folded log say so

## Goal
A `SourceLog` with `local: true` that `decisionSource` or a caller builds without the folded decision log reads, since ark-package/1.5, as if the repository had no decision log: `adr:<id>` links in `relate` are reported as `issue/unknown-source`. Before, such a source (hand-made data of `ForeignSubject`s, as `IssueOptions.sources` documents) was checked. Found in ?127: `readIssues` and `readIssueSources` always attach the log, so no command or tool is affected; a library caller of `@nikovirtala/issues/kind` with its own `SourceLog` is.

## Done when
- Decide whether `relate` refuses such a source, reads it as records (a general way for ledger to take a log of the repository as records), or the type says that a local source carries its log
- A test shows the chosen behaviour
