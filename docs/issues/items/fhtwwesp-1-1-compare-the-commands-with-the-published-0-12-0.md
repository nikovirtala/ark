# ark-package/1.1 Compare the commands with the published 0.12.0

## Goal
A script runs the published adr and issues 0.12.0 and the workspace build side by side on copies of the same repositories, and fails on any difference. It is what later tasks prove "nothing changed" with.

## Notes
Touches `scripts/parity/` (new), one step in the `lint, build and verify` job of `.github/workflows/ci.yml` (branch protection requires that job by name, so it keeps it), `AGENTS.md`.

- Compares stdout, stderr, exit code and the files written, for every command of both tools, in text and `--json`: reads, `--ref`, `--source`, `verify`, and writes. Ids, times and versions in the output are normalised, and nothing else is.
- It is how ARK-3, ARK-6 and ARK-9 are checked in every later task.
- Repositories: ark's own logs at HEAD, and a fixture with broken links, duplicates of duplicates, cycles, an uncached source, a log with no config, and a shallow clone.
- The commands and the binaries under test are data, so 3.5 can add `ark adr` and 3.7 the packed package. Allowed differences are a list with a requirement id each. It starts empty.

## Done when
- CI runs it, and it reports no difference on `main`
- A test changes one word of one message in a build and the comparison fails, naming the command and showing the two outputs
- `AGENTS.md` says in two lines what it is and how to run it
- The pull request says how long it takes in CI
