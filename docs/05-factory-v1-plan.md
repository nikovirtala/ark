# Factory: Plan

> **Status:** Draft

This plan turns the [factory design](05-factory-v1.md) into phases, gates and tasks of one pull request each. It holds only what doesn't change task by task. The tasks are issues, and their state is read from the issue logs and the [delivery board](delivery/), never from this page. The board is local: open it with any static server (`npx serve docs/delivery`, then `/?plan=factory`).

The plan is named `factory`. Its [plan issue](issues/items/j8tkmkhs-plan-factory-ark-works-its-own-issues.md) and phases are in ark's issue log. Each task lives in the log of the repository whose code it changes (ark, kiro-remote, draft or longplay) and is part-of an ark phase. A task's branch is `factory/<id>-<slug>`, and its commit and pull request titles are `<type>(factory/<id>): …`.

## Roadmap

```mermaid
flowchart TD
  p0["Phase 0: Decide<br/>design accepted; the first homes chosen"]
  p1["Phase 1: Observe<br/>reports reach the intake; 7 days of measures"]
  p3["Phase 3: Shadow review<br/>14 days of App verdicts beside Niko's"]
  p2["Phase 2: Triage<br/>10 reports triaged, no reporter text crossing"]
  p4["Phase 4: Routine flow<br/>the papercut lane open; 5 merged with no click"]
  p5["Phase 5: Channels<br/>a fix promoted with no click; a rollback drill"]
  p6["Phase 6: Learn<br/>a proposal from a real correction settled"]
  p0 --> p1 --> p2 --> p4 --> p5 --> p6
  p0 -.-> p3
  p3 --> p4
  style p5 fill:#fde68a,stroke:#b45309
```

Phase 3 starts beside Phase 1, as the design's pilot asks: shadow review decides nothing, so it runs from the start. Phase 5 is the cut-over, the one phase that changes what other repositories' agents run.

## Ground rules

1. **Build beside, then switch.** Until Phase 5's cut-over, consumers keep exact pins (R4 in [03-setup](03-setup-v1.md)) and ark runs its tools from its previous release (ADR-0017). Nothing the factory merges reaches another repository's agents without a pin bump a person reviews.
2. **One task, one pull request,** in the repository whose code it changes. Each leaves `main` releasable, and each closes its own task's issue.
3. **Every task has a way back.** Each automated actor ships switched off, behind a switch in `factory.toml` (in kiro-remote's config until `factory.toml` exists), and switching it off is the way back. Anything else is a revert.
4. **Observe before acting.** Every actor that will later act (the intake, triage, the reviewer App, the dispatcher, the promote job, the breaker) first runs in a mode that records what it would do and does nothing else. It acts only once its phase's gate is met.
5. **Nothing old is removed until its gate.** Niko's review stays on every pull request until a lane opens at Gate 4; exact pins stay until Gate 5.
6. **A phase ends at its gate.** Later tasks may be built ahead while they are inert, but nothing depends on a phase until its gate is met.
7. **Frame paths stay Niko's.** A task that touches `.github/`, `.kiro/`, `.claude/`, `CODEOWNERS`, `factory.toml`, a prompts file, an event schema, `docs/adr/` or a design doc says so in its Notes, and he reviews it whoever wrote it.

**Keeps running:** ark's packages keep publishing on every merge to `main`, and its `self-update` pull request keeps bumping ark's own pins. kiro-remote keeps serving sessions, links, waits and wakes on its feed. draft keeps working from its own `main`. longplay's and kiro-remote's ark tools keep their exact pins until the cut-over.

## Phases

Each phase issue holds the phase's intro as its Goal and its gate as its Done when, and is closed only with the evidence that the gate is met.

- [Phase 0: Decide](issues/items/3633g17p-phase-0-decide.md). The design is accepted, and the homes the first phases build on are chosen. Decisions needed later sit at the start of the phase that needs them. **Gate:** the design reads Accepted on `main`; where the reviewer App's store runs, how triage's issues reach `main` and where the known-issues list is published are accepted ADRs; every open decision left in the design names the task that closes it.
- [Phase 1: Observe](issues/items/p514vn2g-phase-1-observe.md). Agents report papercuts and a sweep finds the ones they worked around, with no automation acting on them. Causes start being recorded. **Gate:** reports from at least two repositories' kiro-remote sessions reach the intake, each with the session it was harvested from, and draft shows hits per papercut, sweep findings not self-reported, and tool error and retry rates over at least 7 days of sessions.
- [Phase 2: Triage](issues/items/kgqt42pf-phase-2-triage.md). A reproduction becomes the only thing that crosses from a report into ark's work. Niko still dispatches and merges. **Gate:** the first 10 reports are triaged: each reproduced one is an issue with its reproduction under `repro/` and no reporter text in it, checked by a test; each unreproduced one is parked for Niko; and a later session sees a templated known-issue line before it calls the tool.
- [Phase 3: Shadow review](issues/items/4qrkwftg-phase-3-shadow-review.md). The reviewer App reviews every pull request and decides nothing; Niko still merges, and draft compares the two. **Gate:** the App has reviewed every ark pull request for 14 days in shadow, each verdict is on its feed, draft shows its agreement with Niko per lane with unsafe disagreements apart, and every reviewed pull request is a case in the eval set.
- [Phase 4: Routine flow](issues/items/zqvjtq0x-phase-4-routine-flow.md). The dispatcher works the queue, and the App's approval merges routine changes one lane at a time. **Gate:** the routine papercut lane meets the design's step 4 gate, is open, and 5 papercuts have merged in it with no human click.
- [Phase 5: Channels](issues/items/1drnpfwp-phase-5-channels.md) (cut-over). Fixes publish to `next`, prove themselves there and on the ring, and promotion moves `latest`. Consumers move from exact pins to `@latest`. **Gate:** a papercut fix reached `latest` through replay, contract, compatibility and bake with no human click, a new session picked it up, and its issue closed from the promotion; and in a drill, a bad release on `next` tripped the breaker, `latest` moved back by itself, and the line stayed frozen until Niko ran `deploy unfreeze`.
- [Phase 6: Learn](issues/items/1taarp6j-phase-6-learn.md). A correction becomes a proposed change to the rubric, a recipe or a prompts file that Niko reads before it applies. **Gate:** a Learn proposal built from a real correction was settled by Niko, and the reviewer eval set ran against it first.

## Handing the work over

- **A task starts when what it reads exists,** whatever its phase. `issues ready` in each repository gives the order. Parallel tasks each get their own session and branch from `main`, and pull requests are never stacked.
- **One task, one prompt.** It is written with the `coding-agent-feature-prompts` skill as a feature already chosen, and names the task id, its Done when and the design section to read.
- **The pull request shows the evidence** its Done when asks for, and closes the task's issue in the same change, with a reason saying how each condition was met. It rebuilds the board's data with `pnpm board` and commits it with the close.
- **A gate is checked, not assumed.** When a phase's last task merges, the gate is checked, and the phase issue is closed with the evidence or the missing task is opened. When the last gate is met, the plan issue closes too.
- **A task that is too big is split,** keeping its id for the part it still does; each part split off takes the next free number in its phase.

## Sources

- [Factory design](05-factory-v1.md)
- [Deployment design](04-deployment-v1.md), for the npm target and the freeze
- ADRs 9t6n5jc6, 6wh6egkw, teyqf2j9, rkxw7ynh, 0j5y197e, va08e4c3, wf97wpac (`node packages/adr/dist/cli.js show <id>`)
- [plan-work skill](https://github.com/nikovirtala/skills/blob/main/plan-work/SKILL.md)
