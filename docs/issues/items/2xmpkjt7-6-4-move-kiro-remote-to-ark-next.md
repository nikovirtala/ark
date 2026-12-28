# ark-package/6.4 Move kiro-remote to ark@next

## Goal
The ring runs ark first.

## Notes
docs/design/ark-move.md, "Version and release". ARK-44, ADR-0031. Work happens in `nikovirtala/kiro-remote`, on a branch there, agreed with whoever works on it at the time. `ark init` from `@next`, then the entries set to `@nikovirtala/ark@next` by hand, and the two dev dependencies swapped. Its `AGENTS.md`, board script and CI call `pnpm exec adr` and `pnpm exec issues`, which the package still brings. pnpm refuses a package younger than its minimum age unless `pnpm-workspace.yaml` excludes it, and today it excludes only two others. This issue is closed in ark's next pull request.

## Done when
- Both committed MCP configs run `@nikovirtala/ark@next`, and the server that a session starts reports 0.1.0
- No file under kiro-remote's logs is in the pull request, and its checks pass
- A Kiro session on that repository reads a decision, writes to an issue through `ark_…` and `issues_…` tools, and the event names the person it acted for
- Claude Code lists the three skills from the server with no `SKILL.md` for it in the repository, which is what ?106 still waits for
