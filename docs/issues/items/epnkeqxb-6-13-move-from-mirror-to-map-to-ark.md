# ark-package/6.13 Move from-mirror-to-map to ark

## Goal
`from-mirror-to-map` runs one `ark` server from `latest`.

## Notes
Private, so its setup wasn't read for this plan. ?75 says that it got ark's setup on 29 November 2026. If it's no longer in use, close this as obsolete. Work happens in `nikovirtala/from-mirror-to-map`, on a branch there. This issue is closed in ark's next pull request. docs/design/ark-move.md, "Moving a repository over".

## Done when
- `ark init` ran from the promoted release and its commit holds no file under the repository's logs
- Each MCP config has one entry, `ark`, on `@latest`, and `ark doctor` exits 0
- `ark verify` finds what `adr verify` and `issues verify` found before the move
- Nothing outside the logs and the changelogs names the old packages
