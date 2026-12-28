# ark-package/5.3 Rewrite the harness hook scripts with ark init

## Goal
Session start, before-edit and Kiro's protect-logs run ark, for every kind the repository has.

## Notes
docs/design/ark-move.md, "Harness hook scripts". ARK-40. Touches `packages/ledger/src/surfaces/{setup-hook-scripts,setup-kiro,setup-claude}.ts`.

- They run `@nikovirtala/ark` at the exact version that wrote them. Session start calls `ark hooks install` once: left alone, it would run `adr hooks install` and put the old registrations back.
- Kiro's `protect-logs.sh` links the README of ark.

## Done when
- Each script runs in a fixture repository in both harnesses' form, with one log and with two, and prints what the old one printed
- No script names `@nikovirtala/adr` or `@nikovirtala/issues`, or runs a command of theirs
- A script someone edited is kept and named
- The scripts are written as 100755
