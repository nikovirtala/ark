# AGENTS.md written by init doesn't say how to set up a clone

## Goal
An agent or person who clones any repository set up with `init --setup` learns from AGENTS.md, before the first commit, the one command that installs the tools' git hooks and index merge drivers in that clone, and following it leaves them installed.

## Notes
Rolling 0.10.0 out to seven repositories (2026-11-29), an agent cloned each one mid-session and committed with no hooks or merge drivers in any of them. The setup installs them only from the Claude Code and Kiro session-start hooks, which never run for a repository cloned after the session started, nor for a person cloning by hand. Only draft has a `prepare` that installs them; blog, kiro-remote, artifact and from-mirror-to-map have no instructions at all, and from-mirror-to-map has no package.json.

Suggestion to verify: init writes the line next to its tool lines (see ?96 for their placement), naming `<tool> doctor --fix-clone` at the pinned version for each tool the repository uses, or one command that does every tool.

## Done when
- After `adr init --setup` and `issues init --setup`, AGENTS.md has one setup line naming a command that works in a fresh clone with or without a package.json.
- Running that command in a fresh clone installs every hook and merge driver the setup expects; `doctor` then reports nothing missing.
- A rerun keeps one such line, updated in place.
