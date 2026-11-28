---
"@nikovirtala/adr": minor
"@nikovirtala/issues": minor
"@nikovirtala/ledger": minor
---

`init --setup` writes a generic setup outside ark's own repository. It pins the version of the tool that runs, writes only that tool's pieces, writes no `prepare` script unless `--prepare` or the config asks (an existing one is kept and reported), writes no template on a rerun, and the generated text no longer names ark's records. What was particular to ark, the previous-release pins and the build-safe `prepare`, now comes from a `[setup]` table in the tool's config (`pins`, `prepare`, `note`). `doctor` reports a clone's missing git hooks with the fixing command and no longer asks for a prepare script nobody wanted. ledger drops `ARK_PINS`, `ArkPins` and `arkPrepare`, and adds `toolSetup` and `readSetupConfig`; the session-start hook asks for `issues ready` only when the repository has an issues log.
