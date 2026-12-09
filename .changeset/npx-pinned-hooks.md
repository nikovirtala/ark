---
"@nikovirtala/adr": minor
"@nikovirtala/issues": minor
"@nikovirtala/ledger": minor
---

The git hooks and the index merge driver now run where the tools are only run through `npx`. They looked for `adr` and `issues` in the work tree's `node_modules/.bin` and on the PATH, so a repository with no `package.json` (its MCP config runs `npx @nikovirtala/<tool>@<version>`) failed every commit and push, and every rebase that touched an index fell back to a text merge. After those two places, the shims and the driver now run the version the repository pins through `npx -y -p @nikovirtala/<tool>@<version>`. `hooks install` and `doctor --fix-clone` record that version (`[setup.pins]`, else the version the MCP config pins, else the running tool's) in each `# ark-register:` line and in the driver; a shim or driver without one, written by an older release, behaves as before. `doctor` reports a shim or driver that records another version than the pin, or none, as a `clone-hooks` or `clone-merge-driver` gap. ledger's `HookRegistration` gains `version`, `installHooks`, `installMergeDriver`, `mergeDriverCommand` and `installToolHooks` take one, `mergeDriverState` returns the version the driver records, and `arkRunLines` takes `versions`; ledger also exports `toolPin` and `runLinesVersions`.
