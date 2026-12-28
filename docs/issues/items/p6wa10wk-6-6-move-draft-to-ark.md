# ark-package/6.6 Move draft to ark

## Goal
`draft` runs one `ark` server from `latest`.

## Notes
It has adr and issues as dev dependencies, its own `.githooks/ark.sh` and CI steps for both. The desktop app finds a global `adr` or `issues` on the PATH, which the owner replaces by hand on each machine. Work happens in `nikovirtala/draft`, on a branch there. This issue is closed in ark's next pull request. docs/design/ark-move.md, "Moving a repository over".

## Done when
- `ark init` ran from the promoted release and its commit holds no file under the repository's logs
- Each MCP config has one entry, `ark`, on `@latest`, and `ark doctor` exits 0
- `ark verify` finds what `adr verify` and `issues verify` found before the move
- Nothing outside the logs and the changelogs names the old packages
- The two dependencies are swapped, and its hooks and CI run unedited
