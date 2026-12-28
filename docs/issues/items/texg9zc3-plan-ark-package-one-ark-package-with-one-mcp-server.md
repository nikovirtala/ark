# Plan: ark-package — one ark package with one MCP server

## Goal
adr and issues become one package, `@nikovirtala/ark`, with one MCP server. The plan ends when the repositories have moved to it and the write commands are generated from declarations.

## Notes
Designs: [design doc](docs/design/ark-package.md) says what is built, [Moving to one ark package](docs/design/ark-move.md) says how it is released and how repositories get there. Decisions: ADR-0034 (hdfh4bjh), ADR-0035 (th6xp188), ADR-0036 (xg56zcmw), with ADR-0029 (va08e4c3), ADR-0030 (0j5y197e), ADR-0031 (wf97wpac) and ADR-0017 (jgdhvxtq).

**Order.** Phase 1 proves the uncertain parts inside today's packages. Phase 2 builds the release channels beside it and needs nothing from it. Then 3 (one package), 4 (shared verbs), 5 (`ark init`), 6 (release and switch, the only phase that changes what other repositories run) and 7 (declared verbs).

**What keeps running.** `@nikovirtala/adr` 0.12.0 and `@nikovirtala/issues` 0.12.0 stay on npm's `latest`, and every repository runs them until its own move in phase 6. ark's own agents run them until 6.14. Every commit of `main` builds, and its workspace tools read and write ark's own logs.

**Ground rules**

1. A pull request that moves code doesn't change what it does, and one that changes behaviour doesn't move code. After a move the existing tests pass unchanged, apart from paths and package names.
2. One task, one pull request, branched from `main` and never stacked. The way back is a revert. No task moves data.
3. No file under a repository's log changes because of the move. ark's own scope globs are the exception: they name paths, so they follow the files, through the tools.
4. The output of `adr` and `issues` stays as 0.12.0's. The comparison of 1.1 and 1.2 checks it. A difference that a design asks for is listed there by name, with the requirement that asks for it.
5. An agent can't get past a policy that it can't get past today.
6. No task adds a changeset before 6.3, except 2.3's for deployment. From 3.2 on, `main` can't release adr or issues any more. A fix that 0.12.0 needs before the switch is brought to the owner, not worked around.
7. Something found on the way is linked `relates-to` its task, never `part-of` a phase, so it can't hold a gate open.
8. The write commands and tools move as they are. Generating them waits for phase 7.

**Side by side.** These touch different files, so they can run at the same time once what they depend on is on `main`:

- 1.1, 1.3, 1.6, 2.1 and 2.4. 1.3 merges after 1.1, once the comparison has run on it. Then 1.4 and 1.5, one after the other, beside 1.2. 3.1 waits for 2.1, since both change `release.yml`.
- 3.2 and 3.3 run alone, one after the other. Nothing else is open while the files move.
- 4.1 and then 4.7 beside the rest of the phase (both add commands to `cli.ts`). After 4.1: 4.2 and 4.8. After those two: 4.3, 4.5 and 4.6.
- 5.1 beside 4.2 to 4.6. 5.6 beside 5.1 to 5.5, but not beside 4.9. 6.1 beside 5.1 to 5.6 (5.7 also changes `ci.yml`), and 6.2 beside 5.7.
- 6.6 to 6.13, each in its own repository.

**Handing over.** `issues ready` gives the order. A task starts when what it depends on is on `main`, whatever its phase. Each gets one prompt, written with the coding-agent-feature-prompts skill, and its own session. Phases and tasks carry the plan's name in their titles, `ark-package/1` and `ark-package/1.1`, since the next plan has a 1.1 too. In the plan's own texts, a bare 1.1 is this plan's. Branches are `ark-package/<id>-<slug>`, titles `<type>(ark-package/<id>): …`. The pull request shows the evidence its Done when asks for, holds the prompts it was built from, has passing checks, and closes its issue with a reason that says how each condition was met. A fresh agent reviews it. A finding holds the merge only if a person can run into it in normal use, it loses work, or it makes a sentence in a decision or design untrue; the rest become issues. A gate is checked when the last task of its phase has merged, and the next pull request closes the phase with the evidence.

**Not built here, on purpose**

- What the factory design asks of promotion beyond ADR-0029 and ADR-0031: replaying recorded reproductions (none are recorded), the automatic watch after a promotion and the circuit breaker. Moving back is a run of `promote.yml` by a person.
- Running a hosted server (?113). ARK-29 to ARK-31 are met by a server that a test mounts over HTTP.
- The plan kind. 0.1.0 only reads links to it (4.8).

The label `needs-niko` marks a task with a step that only the owner can take.

## Done when
- Every gate is met
