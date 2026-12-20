# Keep each kind apart from CLI and MCP code inside the ark package

## Context
ADR-0006 made every ledger-based tool export its kind from a `@nikovirtala/<tool>/kind` subpath that loads no CLI or MCP code, so issues could fold adr's log without loading adr's surfaces. With adr and issues as kinds in one package (hdfh4bjh), and links between kinds checked by ledger (th6xp188), no kind has to import another, and nothing outside ark imports a kind: kiro-remote and draft use the CLIs and MCP servers only. The boundary still matters inside the package: MCP policy has to stay in the server (ADR-0013), and folding a log shouldn't load a CLI. The design is [One ark package](../../design/ark-package.md).

## Decision
Inside `@nikovirtala/ark`, each kind keeps a kind module apart from its surface module.

- **The kind module** (`src/kinds/<kind>/kind.ts` and what it imports) holds events, log rules, the fold, the projection, the verb declarations and the verbs' write handlers, so a write holds the same rules from every surface. It imports only ledger's root entry, never another kind and never CLI or MCP code.
- **The surface module** holds only what belongs to one surface: CLI rendering and prompts for input, and the MCP listing conditions, call checks and unavailable reasons. The surfaces look these up by the names a declaration gives.
- **ledger's entries stay as ADR-0006 set them**: the root entry holds no CLI, MCP or test code, and `cli`, `mcp` and `testing` are separate entries that don't import each other.
- **No public kind subpath.** ark exports only its binaries and `./package.json` until someone outside ark needs a library entry.

A test in ark fails if a kind module's import graph reaches another kind, CLI code or MCP code, as `kind-isolation.test.ts` does in adr today, and ledger's `layers.test.ts` stays.

## Scope
The module boundaries in `packages/ark/src/kinds/**`, ledger's entry points in `packages/ledger`, the `exports` of `packages/ark/package.json`, and the tests that enforce them. It replaces ADR-0006's public `/kind` subpaths and keeps its boundary.

## Consequences
Easier: one rule for every kind, kept inside one package; verb declarations can name policies without the kind importing them.

Harder: a project that wants to fold an ark log as a library can't until a public entry is added back, which needs its own decision.

Risk: a boundary inside one package is easier to cross by accident than one between packages; the isolation test is what holds it.
