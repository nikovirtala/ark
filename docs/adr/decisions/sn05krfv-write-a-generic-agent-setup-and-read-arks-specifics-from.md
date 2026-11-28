# Write a generic agent setup and read ark's specifics from [setup]

## Context
ADR-0017 runs ark's own tools from the previous release, and ark builds its tools as workspace packages. `init --setup` was written against ark alone, so it wrote ark's previous-release pins, ark's build-safe `prepare` script, hooks for both tools and references to ark's records into every repository (?74). The published adr 0.8.0 pinned 0.7.0 and added a `prepare` script that runs a file that exists only in ark, so every install in another repository failed. The design (docs/03-setup-v1.md, "Every other repository") says ark's specifics are settings in ark's own config, but names neither where nor which.

## Decision
We will write a generic setup by default and read everything particular to ark from a `[setup]` table in each tool's own config (`adr.toml`, `issues.toml`), because both files already exist and each tool reads only its own. The keys are `pins` (tool name to exact version, replacing the running version), `prepare` (the `scripts.prepare` to write) and `note` (one line for the generated scripts' headers). Without the table, a tool pins the version that is running, writes only its own pieces, writes no `prepare` script unless `--prepare` asks, writes no template on a rerun, and refers to nothing in ark's records. The shared hook scripts run a sibling tool only when its config is in the repository and its setup pinned it there (in `[setup.pins]`, or its own MCP entry). ark's configs set all three keys, so R9 still reproduces ark's committed setup, and the release's pin bump edits `[setup.pins]`, not code. The shared code is a table of tools plus one module per harness, so a third tool or harness adds a row or a module.

## Scope
packages/ledger/src/surfaces/ark-setup.ts
packages/ledger/src/surfaces/setup-config.ts
packages/ledger/src/surfaces/setup-hook-scripts.ts
packages/ledger/src/surfaces/tool-init.ts
docs/adr/adr.toml
docs/issues/issues.toml
scripts/bump-ark-pins.mjs

## Consequences
Easier: a repository that adopts one tool gets a setup that installs and runs, the fixture tests (R11) hold that for every tool, and the pin bump changes two config tables instead of a constant in code. Harder: both tools' configs must carry the same `[setup]` values for the shared files to come out the same whichever tool runs first, and a mismatch shows as a rewrite on the next run. Risk: a sibling tool's version in the shared scripts comes from `[setup.pins]` or its MCP entry, so a repository that sets up the tools at different versions pins the sibling in the shared scripts at the version its own setup wrote.
