# ark-package/6.12 Move blog to ark

## Goal
`blog` runs one `ark` server from `latest`.

## Notes
Private, so its setup wasn't read for this plan. ?106 says that it has a check of its own for skill copies (`scripts/check-skills.mjs`), which the move may make pointless. Work happens in `nikovirtala/blog`, on a branch there. This issue is closed in ark's next pull request. docs/design/ark-move.md, "Moving a repository over".

## Done when
- `ark init` ran from the promoted release and its commit holds no file under the repository's logs
- Each MCP config has one entry, `ark`, on `@latest`, and `ark doctor` exits 0
- `ark verify` finds what `adr verify` and `issues verify` found before the move
- Nothing outside the logs and the changelogs names the old packages
