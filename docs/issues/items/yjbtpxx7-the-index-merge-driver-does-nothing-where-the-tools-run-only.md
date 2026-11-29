# The index merge driver does nothing where the tools run only through npx

## Summary
The merge driver that `init --setup` names in `.gitattributes` (`docs/adr/index.md merge=adr-index`) looks for `node_modules/.bin/<tool>` or `<tool>` on PATH. A repository that runs the tools only through `npx @nikovirtala/<tool>@<pin>`, as its MCP config and CI do, has neither, so every rebase that touches the index falls back to a text merge.

## Steps to reproduce
1. In a repository with no package.json (from-mirror-to-map) or without the tools as dependencies (longplay before 2026-11-29), run `adr init --setup` with `index = "committed"`, then `adr doctor --fix-clone`.
2. Rebase two branches that both wrote decisions.

## Expected
The driver renders `index.md` and the rebase continues.

## Actual
The driver prints `ark merge driver: 'adr' is not installed; git merged index.md as text` and the rebase stops on `index.md`.

## Done when
- The rebase above completes with `adr index --check` passing, with no `node_modules` and no global install.
- A test covers a repository whose only way to run the tool is the version the setup pinned.
