# Decide whether @nikovirtala/ledger is promoted to latest

## Goal
release.yml publishes ledger to next, and no workflow moves its latest, which stays on the 0.0.0 placeholder.

## Notes
Found while building ?130. promote.yml offers adr, issues, deployment and ark, as the task asked. adr and issues depend on ledger by a version range, so their installs don't read ledger's latest. If a person installs @nikovirtala/ledger or ledger gets a consumer, it needs an entry in PACKAGES in scripts/promote.mjs, a workflow input option, and a second trusted publisher. If not, RELEASING.md should say so.

## Done when
Either promote.yml can move ledger's latest, or RELEASING.md says why it doesn't.
