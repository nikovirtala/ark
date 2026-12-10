# Stop writing SKILL.md for harnesses that load served skills and remove what init wrote

## Context
ADR afxyze6v moved adr's and issues' skills to the MCP Skills extension and kept `init` writing a SKILL.md for every harness until harness detection (?75) and cited client support exist. Claude Code lists the extension's skills since 2.1.331 (public beta; github.com/modelcontextprotocol/ext-skills docs/implementations.md, read 10 December 2026), so its copy only drifts from the version the MCP server runs (?109). Kiro is not on that list. Repositories set up by 0.11.0 or older carry `.claude/skills/<tool>/SKILL.md` and an AGENTS.md line naming it, and nothing removes them. Today's detection (a `.claude/` or `.kiro/` directory) is enough to tell the harnesses apart, so this does not need ?75. The accepted decision says init keeps writing the files, so this amends its last bullet.

## Decision
`init --setup` writes a SKILL.md only for a harness whose module says its client does not load served skills. Each harness module declares that with the cited source beside it (`LOADS_SERVED_SKILLS`), so a new harness, or Kiro gaining support, is one line.

- Claude Code gets no file. Kiro keeps `.kiro/skills/<tool>/SKILL.md`.
- `init` removes files it no longer writes. On `init --setup`, for a harness that no longer gets a file, it deletes `<dir>/<tool>/SKILL.md` when its text is the current skill or one a release wrote (a fixed SHA-256 list per tool: every release since the skill first shipped carried one text, and no later release adds to the list), then the emptied directories (`<tool>/`, and `skills/` when nothing else is in it), and stages the deletion. An edited copy stays, with a note naming `<tool> init --setup --force <harness>.skill.<tool>`, which removes it. Other skills in the directory are never touched. The removal is generic over harnesses.
- The AGENTS.md pointer names the first SKILL.md init writes in the run, or the served URI `skill://<tool>/SKILL.md` (readable with `resources/read`) when init writes none. A rerun replaces only the exact line `agentsPointer` produced that names a file init no longer writes, or the URI once a file exists; a hand-written line stays, with a note.
- An explicit `--skill` still writes the file where asked: alone to `.claude/skills/<tool>` or `--skill-dir`, with `--setup` for every chosen harness, retiring nothing.
- doctor reports a leftover copy for such a harness as `skill-redundant` and a pointer line naming a missing SKILL.md as `skill-pointer`; neither makes it exit 1.

Options considered:
1. Keep writing every file until ?75 (the decision in afxyze6v): no code, but every Claude Code repository keeps a copy that drifts.
2. Stop writing the copy and leave the existing ones: new repositories are right, but kiro-remote, longplay and ark keep theirs until someone deletes them by hand.
3. Stop writing and remove the copies init wrote (chosen). Deleting a file in a rerun is new behaviour for init, so it is limited to texts a release wrote and to the harnesses the repository uses.
4. Name only the Kiro file, or only the URI, in the pointer. The pointer is for agents that do not load skills: a file is readable by all of them where one exists, and the URI is the only name that stays true with no file, so the rule is the first file written, else the URI.

## Scope
packages/ledger/src/surfaces/setup-claude.ts, packages/ledger/src/surfaces/skill-copies.ts, packages/ledger/src/surfaces/tool-init.ts, packages/ledger/src/surfaces/doctor.ts, packages/adr/src/cli/init.ts, packages/issues/src/cli/init.ts, packages/adr/src/skill-history.ts, packages/issues/src/skill-history.ts

## Consequences
Easier: a Claude Code repository carries no SKILL.md to keep in step, and rerunning init in kiro-remote, longplay and ark (after its pin bump) removes `.claude/skills` and fixes the pointer lines with no hand edits. Adding a harness is one line, and so is Kiro gaining support, whose `.kiro/skills` then goes the same way.

Harder: init now deletes files, so the rule for which ones is code to maintain. The hash list is fixed; if a release ever wrote a different Claude Code copy it would have to be added. An agent that does not load skills and reads the pointer in a Claude-only repository needs MCP `resources/read` to get the text, not a file. Claude Code needs 2.1.331 or later to load the served skill.

Risk: the extension is Beta. If Claude Code stopped supporting it, the harness line flips to false and the next init writes the file again.
