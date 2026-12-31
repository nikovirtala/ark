# AGENTS.md

## Terminology

The unit of work we ship is a **change**: one coherent piece of
behavior or functionality we deliver. A pull request is just the
review-and-merge mechanism a change goes through; it is not the work
itself. A change might go out in one pull request or several, and you
should describe the work in terms of changes.

Say "pull request" only when you mean the actual pull request object,
such as opening one, linking to one, or responding to review comments
on it, and always write it out in full rather than abbreviating it.

## Git history

Linear history is required.

- Before starting work and again before merging, run `git fetch` and rebase your branch onto `origin/main`.
- After a pull or checkout that moves or renames a package (such as `packages/adr` becoming `packages/ark`, or `packages/issues` moving into it), run `pnpm install && pnpm build` before you commit: until then ark's git hooks run the old build and `git commit` and `git push` fail with a stack trace (`Cannot find module`).
- After rebasing, check every commit builds: `git rebase --exec scripts/check-commit.sh origin/main`. This check does not run tests; they run at the branch tip.
- Merge only via fast-forward or GitHub's "Rebase and merge", so `main` gets the reviewed commits as they are; no merge commits, no squash merges.
- Never force-push `main`. On your own branches, use `git push --force-with-lease`, never `--force`.
- Undo changes on `main` with `git revert`, never by rewriting history.

## Commits

- Each commit is atomic: one logical change, self-contained.
- Each commit passes `scripts/check-commit.sh` on its own: lint always, and, unless only Markdown changed (outside `docs/adr/`, `docs/issues/` and `packages/*/src/`, and not listed in `scripts/test-inputs.txt`), install, a build from an empty `dist/`, `adr verify`, `issues verify` and the index checks. So `git bisect` works at every point in history. Tests run at the branch tip, not at every commit: a commit in the middle of a branch can fail its tests, and `main` can carry such a commit. See "Finding a regression".
- To amend an earlier commit on your branch, use `git commit --fixup=<sha>` rather than piling on "address review" commits.
- Squash fixups before merging: `git rebase -i --autosquash origin/main`. `fixup!` and `squash!` commits must **never** reach `main`.

## Commit messages

Follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/):

    <type>(<optional scope>): <description>

    [optional body]

    [optional footer(s)]

- Types: `feat`, `fix`, `build`, `chore`, `ci`, `docs`, `perf`, `refactor`, `revert`, `style`, `test`.
- Description: imperative mood, starting with a lowercase letter (the rest keeps its natural casing), no trailing period, ≤72 characters.
- Breaking changes: add `!` after the type/scope and a `BREAKING CHANGE:` footer explaining the impact and migration.
- The body explains *why*, not *what*.

## Pull requests

- Open a **draft** pull request as soon as your branch has its first commit: push the branch and open the PR against `main` right away. Don't wait until the work is finished.
- Push after every new commit (including `fixup!` commits, using `--force-with-lease` when history was rewritten), so the PR always matches your local branch. Pushing doesn't require rebasing or a full per-commit test run; CI covers the tip of each push.
- While the work is in progress, run tests as you normally would: on your working tree or the branch tip. Don't rebase onto `origin/main` or run per-commit checks after each fixup or before each push.
- Keep the PR description up to date as the work changes: what the change does, why, what's still left, and how it was tested.

### Before marking ready for review

Do this once, when the work is complete and you're about to request review, not earlier:

1. Squash all `fixup!`/`squash!` commits (`git rebase -i --autosquash origin/main`).
2. Rebase onto the latest `origin/main`.
3. Verify every commit builds: `git rebase --exec scripts/check-commit.sh origin/main`.
   The script runs lint for every commit. Unless only Markdown changed (outside `docs/adr/`, `docs/issues/` and `packages/*/src/`, and not a file that tests read; `scripts/test-inputs.txt` lists those), it also runs install, a clean build from an empty `dist/`, `adr verify`, `issues verify` and the index checks. It runs no tests, so it takes seconds per commit. On this repository's last 5 commits of `main` it took 27 s (572 s with tests), on the last 17 it took 89 s (2036 s with tests).
4. Run the tests on the branch tip: `pnpm test`, or `scripts/check-commit.sh --tests origin/main` for the tests of the packages the branch changed and their dependents (it also rebuilds from an empty `dist/`). Tests run once, on the final tip.
5. Push with `--force-with-lease` and wait for CI to go green. CI tests the tip of each push.
6. Finalize the PR description.

If step 3 or 4 fails, fix the offending commit (fixup + autosquash), then rerun steps 2–5. Don't repeat the checks for any other reason.

### Marking ready

- Mark the PR **ready for review** (remove draft status) only after all of the above is done and nothing is left to do.
- Use `gh pr ready <number>` or the GraphQL `markPullRequestReadyForReview` mutation. The REST API can't remove draft status. If your environment can't run either, say so explicitly when you hand off, and ask the maintainer to click "Ready for review".
- If review requires more work, move the PR back to draft, make the changes with ordinary pushes, and repeat the "Before marking ready for review" steps once before marking it ready again.

## Finding a regression

When a test fails on a branch tip or on `main`, find the commit that broke it with `git bisect` and the tests:

    cp scripts/bisect-tests.sh /tmp/
    git bisect start <bad> <good>
    git bisect run /tmp/bisect-tests.sh [<package>...]

Always run the copy: commits from before `scripts/bisect-tests.sh` existed don't have it, and `git bisect run` stops on the missing script (exit 127). For each commit, the script installs, builds from an empty `dist/` and runs the tests of the named packages (every package when none is named; `adr` and `issues` mean ark's tests where they are kinds of ark, so that a bisect across the moves works with the same name on both sides). Name the failing package to save time. A commit that can't be installed or built is skipped (exit 125), not marked bad. `scripts/check-commit.sh --tests <base>` also works for a branch, but it marks a commit bad for a lint or log failure too, and without `<base>` it tests only the packages the commit itself changed.

`scripts/parity/` runs the published `adr` and `issues` 0.12.0 and the workspace build side by side on copies of the same repositories, and fails on any difference in what they print, how they exit and what they write; a difference that a design asks for is listed with its requirement id in `scripts/parity/allowed.mjs`.
Run it with `pnpm build && pnpm parity` (`--filter <text>`, `--repo <name>` and `--shard <i>/<n>` narrow it, `--self` compares the baseline with itself); its own tests are `pnpm test:parity`, and CI runs both in the `parity` jobs.
`--packed <dir or tarball>` runs the packed `@nikovirtala/ark` as `npm install` puts it in a directory outside the workspace instead of the workspace's `dist/`: CI's `parity-shard` jobs compare that, and `node scripts/test-packed.mjs` (the `packed` job) packs, installs and checks it (no `dist/types`, no `@nikovirtala/ledger`, no MCP code for a command that needs none, and the `ark mcp` tests on the installed bins).

## Test file durations

vitest runs one file's tests one after another in one worker. A file that takes longer than its package's summed file time divided by the worker count finishes last, however the other files are scheduled. `pnpm test:durations` runs every package's suite and lists the files that break this rule (`scripts/check-test-durations.mjs` explains the options, and also reads saved vitest JSON reports). Split a file that breaks it along the outermost loop of its test matrix, and give each property test its own file. Shared setup goes in the package's `src/test-support/` (`src/kinds/<kind>/test-support/` in ark, `src/testing/` in ledger).

CI can run one package's tests in several jobs: `scripts/test-shards.mjs` holds the number of jobs for each package (one today), and each job runs `vitest run --shard <i>/<n>`, which gives every test file to exactly one shard. `pnpm test:durations` runs a split package in the same shards and judges each shard's report as the job it is.

## Review findings

Every review of a pull request follows the `code-review` skill (see "Generic skills"), and ends in a file in `docs/reviews/`: `docs/reviews/<date>-pr-<number>.md`, written as that skill's `references/review-file.md` describes. A tiny change and a review that finds nothing get one too. The main agent writes it and pushes it to the pull request's branch, whoever reviewed, alone in its commit, with the message `docs(reviews): review pull request <number>`, and waits for CI on that commit. A commit that only adds a review file runs lint and the log checks, builds nothing and runs no tests (`scripts/check-commit.sh` treats it as Markdown, and CI selects no package for it), so it doesn't reopen the checks of "Before marking ready for review". After a rebase, the skill says how to tell whether the review still holds. The folder holds other forms too (a design review, four reports written after their merges), which `docs/reviews/README.md` tells apart from a code review file by the front matter `schema: code-review/v1`. An unfixed security weakness goes to the owner in chat, and never into the review file or an issue.

ark tracks its open work in `docs/issues/` with its own `issues` tool (`pnpm exec issues` after `pnpm build`). Code reviews use it for findings that don't block. The skill's names and ark's severities map like this:

| Skill | ark | What happens |
| --- | --- | --- |
| must fix | high, medium | Blocks the review. Fixed in the pull request. |
| minor | low | Fixed in the pull request only when it's a one-line change to code the pull request already touches. Otherwise filed as an issue. |
| older than this change | any severity | The base does it too. Filed as an issue, or commented on the issue that has it. |

The review file names each finding's skill class and adds ark's severity in brackets, for example `must fix (high)`. The tier of the skill (low, medium, high) is the risk of the whole change, and is not a finding's severity.

- A finding that is filed gets an issue in the same pull request, with the evidence, scope globs on the affected files, a Done when, and a `relates-to` link to the issue the pull request works on.
- Before filing, look for an existing issue (`issues for <path>`, and `issues search` once it exists). Comment on it instead of filing a duplicate.
- Agents file with `ARK_AGENT` set and `ARK_ON_BEHALF_OF` naming the person they act for.
- List the filed issues in the pull request description under "Filed for later", and in the review file under the finding.
- Design reviews don't file issues. Their low findings are fixed in the design.

Where the skill and ark can't both be followed, ark's rule holds:

- **Who files.** The skill sends findings older than the change to the author to open. In ark the main agent files them, as it pushes the review file, in a commit before the review file. A commit that only adds issue records is one that the skill says doesn't reopen the review. The author fixes the must-fix findings, as in the skill.
- **How many minor findings.** The skill reports three at most. ark keeps that: the main agent keeps the three worth the author's time, and what it drops is not filed. What it reports follows the table above.
- **Fixing a minor one.** The skill leaves the choice to the author. ark's one-line rule decides it.

## Generic skills

These skills are read where they live, in [nikovirtala/skills](https://github.com/nikovirtala/skills), not copied here. Read the skill's `SKILL.md` before the work it covers, and follow it.

| Skill | Path in nikovirtala/skills | Use when |
| --- | --- | --- |
| design-docs | `design-docs/SKILL.md` | Designing a change: a problem whose solution isn't obvious |
| plan-work | `plan-work/SKILL.md` | Turning a design into phases and tasks, recorded as issues |
| documentation | `documentation/SKILL.md` | Writing or reviewing pages under `docs/` |
| code-review | `code-review/SKILL.md` | Reviewing a pull request, branch or diff, or judging whether a change is ready to merge. Every review of a pull request ends in a file in `docs/reviews/` |
| coding-agent-feature-prompts | `coding-agent-feature-prompts/SKILL.md` | Choosing the next feature and writing the prompt for a coding agent |

Architecture decisions in this repository are managed by adr: if your agent doesn't load skills, read .kiro/skills/adr/SKILL.md before changing architecture, and follow it.

Issues in this repository are tracked with issues: if your agent doesn't load skills, read .kiro/skills/issues/SKILL.md before starting, continuing or finishing work, and follow it.
