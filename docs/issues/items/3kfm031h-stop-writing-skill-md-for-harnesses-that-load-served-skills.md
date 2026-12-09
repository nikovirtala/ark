# Stop writing SKILL.md for harnesses that load served skills

## Goal
Once harness detection records the harnesses (?75) and client support can be cited, init --setup stops writing a SKILL.md for a harness that loads served skills, or writes it only when asked.

## Notes
skillFileHarnesses in packages/ledger/src/surfaces/setup-claude.ts is the one place that decides which harnesses get a file; it returns every harness today. Kiro and Claude Desktop have no cited support for the Skills extension (ext-skills implementations list, 9 December 2026). doctor already checks every harness directory, so a copy left behind is still reported.

## Done when
- skillFileHarnesses leaves out a harness that loads served skills, with a test and a cited source.
- The adr and issues READMEs and docs/03-setup-v1.md say which harnesses still get files.
