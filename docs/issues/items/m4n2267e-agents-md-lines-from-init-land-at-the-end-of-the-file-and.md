# AGENTS.md lines from init land at the end of the file and repeat per harness

## Goal
After `adr init --setup` and `issues init --setup`, AGENTS.md has one line per tool, next to each other, wherever the first one is, pointing at a skill file that exists, however many times init runs and whichever harnesses it writes for.

## Notes
Evidence from 0.10.0 (2026-11-29):
- kiro-remote and longplay already had adr's line at the top of AGENTS.md; `issues init` appended its line at the very end, after hundreds of lines about deploying. In artifact, with no line yet, both landed at the end.
- from-mirror-to-map: the first run saw only `.kiro/` and wrote both lines pointing at `.kiro/skills/…`. After `mkdir .claude` and a rerun, init appended two more lines pointing at `.claude/skills/…`, so the file said the same thing twice.

Suggestions to verify: insert after the sibling tool's line when there is one; treat a line that differs only in the skill path as the same piece and rewrite it in place.

## Done when
- In a fixture whose AGENTS.md starts with adr's line and has other sections after it, `issues init --setup` puts its line directly after adr's.
- Running init for Kiro only, then again with `.claude/` present, leaves one line per tool.
- Every skill path an AGENTS.md line names exists after the run.
