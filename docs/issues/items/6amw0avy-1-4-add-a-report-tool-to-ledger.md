# 1.4 Add a report tool to ledger

## Goal
@nikovirtala/ledger/report: an MCP tool that validates a report (tool, version, arguments, output, expected, workaround, note) against its schema and returns, with no network call. When to call it lives in ledger's prompts file.

## Notes
docs/05-factory-v1.md, Detection and intake (The report tool) and Generality seam 2. The intake in kiro-remote harvests the calls; the tool sends nothing. Frame path: prompts file.

## Done when
- A valid report returns; an invalid one is refused naming the field.
- A test fails if the tool opens a connection or writes a file.
- The schema is exported for the intake to pin.
