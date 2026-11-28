# Resolve conflicts in a generated index.md without a person

## Problem
Every write of adr or issues renders `index.md`, so two branches that each write the log conflict on it as soon as one is merged (decision btjpf9g1 accepts this: "rerun adr index during the rebase"). The conflict is never a real one: `index.md` is a projection of the events, and the events themselves never collide, because each is its own file. Yet every rebase stops, and a person or agent has to know the trick: resolve the file by hand or pick a side, run `issues index` (or `adr index`), `git add` it and continue.

It happened again in nikovirtala/blog on 2026-11-28: blog#32 (task 2.1) was rebased onto blog#31 (Q-1 recorded, Phase 1 closed). The only conflict was `docs/issues/index.md`, with rows on each side, and the fix was `issues index --no-commit` and `git rebase --continue`. Every project that uses ark with more than one open branch pays this on every rebase, and an agent that does not know the trick may hand-merge the rows and leave a wrong index for `verify` to catch later.

## Proposal
Let git resolve it. `adr init` and `issues init` (and `--setup`) register a merge driver for the log's index, for example `docs/issues/index.md merge=ark-index` in `.gitattributes`, with the driver configured as `issues index --merge %O %A %B %P` (and the adr equivalent). The driver ignores the three versions it is given, renders the index from the events in the work tree (which git has already merged, since they never conflict), writes it to `%A` and exits 0. A rebase or merge then carries on without stopping, and the result is exactly what `issues index` would write.

Git reads merge drivers only from config, never from the repository, so the tool also needs a one-line way to install the driver (`issues init --merge-driver`, or a `verify` finding that names the missing config), and the hooks ark installs can set it. Where the driver is missing, nothing changes from today.

## Alternatives
- `merge=union` in `.gitattributes`: needs no config, but keeps both sides' rows, so a moved or closed issue shows twice and the numbers line is wrong; `verify` then fails on index/stale.
- Keep `index.md` out of git: no conflicts, but loses what decision btjpf9g1 commits it for, the status and numbers on the forge and in shallow clones.
- A post-rewrite or post-merge hook that reruns the index: runs only after git has already stopped on the conflict.

## Done when
- With the driver installed, rebasing a branch whose only conflict would be the log's `index.md` completes without stopping, and the rebased `index.md` is what `issues index` renders (`issues index --check` passes). The same holds for adr's `index.md`.
- A test reproduces the blog#32 case: two branches each add an issue event, one is merged, the other rebases cleanly.
- Without the driver configured, `verify` (or `init`) says how to install it, and nothing else changes.
- A decision records the driver and amends decision btjpf9g1's consequence about rerunning the index during a rebase.
