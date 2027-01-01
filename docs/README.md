# ark documentation

This directory holds ark's design docs and its live decision and work logs. Read this page first, then follow the reading order below.

## Read this first, then this

Follow this path from the top. Each step builds on the one before it.

1. [What ark is and why](00-ark-v1.md) (explanation). Read this first: the problem ark solves, the mechanism-vs-meaning split between ledger and its kinds, the monorepo layout, and the roadmap.
   [One ark package](design/ark-package.md) (explanation) replaces its packaging, versioning and surfaces: one package and one MCP server, kinds that declare their own write verbs, and reads and links that work the same for every kind. [Moving to one ark package](design/ark-move.md) (explanation) says how it is released and how repositories get there.
2. [The adr tool](01-adr-v1.md) (explanation). How the decision kind models architecture decisions as frozen bodies plus an append-only event log.
3. [The issues tool](02-issues-v1.md) (explanation). How the issue kind models work as living bodies plus an event log, and how it links to accepted decisions.
4. [Agent setup](03-setup-v1.md) (explanation). How a repository wires the tools for coding agents: MCP servers, skills, hooks and permission rules.
5. [The deployment member](04-deployment-v1.md) (explanation). How a project's pipeline deploys, checks, runs its one-off tasks and freezes itself on a failure, and what agents may do with it.
6. [The loop](06-loop-v1.md) (explanation). How work moves through a project that uses ark: decide, build, check, ship and learn, with a record from every step, sized to the work.
7. [Factory](05-factory-v1.md) (history, partly in force). Replaced by the loop, except release channels, the circuit breaker and event format compatibility.

Designs that are proposed or being built live in [design/](design/):

- [Plans as a kind of record](design/plan-kind.md) (explanation, proposed). What a plan, a phase, a gate and a task are in ark, and how they are numbered.

## Use the tools

Each package README is the usage reference for its tool. Reach for these when you want commands, flags and configuration rather than rationale.

- [adr README](../packages/ark/src/kinds/adr/README.md) (reference and how-to). Install, commands, config, MCP server and library for the decision tool.
- [issues README](../packages/ark/src/kinds/issues/README.md) (reference and how-to). Install, commands, config, MCP server and library for the issue tool.
- [ledger README](../packages/ledger/README.md) (reference). The shared core library that adr and issues are built on; internal at 0.x.

## Read the live logs

ark records its own decisions and work with its own tools. These logs are the running history, not design docs.

- [Decision log](adr/) (reference). ark's architecture decisions. List them with `pnpm exec adr list` from the repository root.
- [Issue log](issues/) (reference). ark's open and closed work. List it with `pnpm exec issues list`.
- [Reviews](reviews/) (history). Three forms, told apart in [its README](reviews/README.md) by the front matter, not the file name: code review files, each for one reviewed pull request, that start with `schema: code-review/v1`; four reports written after their merges (#180, #181, #185, #187), whose names match `<date>-pr-<number>.md` but that have no front matter and don't follow that schema; and dated reviews of design docs, each pinned to the commit it reviewed. All are records, not guidance: the design doc says what holds now. A program reads only the files that start with `schema: code-review/v1`.

## Map the architecture

For a short codemap with the key invariants and pointers back into these docs, read [ARCHITECTURE.md](../ARCHITECTURE.md) at the repository root.
