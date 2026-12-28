# ark-package/6.7 Move skills to ark

## Goal
`skills` runs one `ark` server from `latest`.

## Notes
The repository has the generated setup. Its board also runs `npx -y @nikovirtala/issues@0.12.0`, named in `AGENTS.md` and `docs/plan/plugins.md`, and `ark init` doesn't change that. Work happens in `nikovirtala/skills`, on a branch there. This issue is closed in ark's next pull request. docs/design/ark-move.md, "Moving a repository over".

## Done when
- `ark init` ran from the promoted release and its commit holds no file under the repository's logs
- Each MCP config has one entry, `ark`, on `@latest`, and `ark doctor` exits 0
- `ark verify` finds what `adr verify` and `issues verify` found before the move
- Nothing outside the logs and the changelogs names the old packages
- The board runs through ark
