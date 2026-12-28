# ark-package/5.4 Move skill files and pointers with ark init

## Goal
Harnesses that read skill files get `ark`, `adr` and `issues`, old copies go, and the lines in `AGENTS.md` name what exists.

## Notes
docs/design/ark-move.md, "Skill files" and "Pointers and attributes". ARK-23, ADR-0033. Touches `packages/ledger/src/surfaces/{skill-copies,tool-init}.ts` and ark's `init`.

## Done when
- A copy of any shipped skill text is replaced, and an edited one is left alone and reported, unless `--force` names it
- The pointer lines that 0.4.0 to 0.12.0 wrote are rewritten, and a line a person wrote is not
- The installed files equal the served skills
