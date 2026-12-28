# ark-package/5.5 Report what a move leaves behind

## Goal
`ark init` and `ark doctor` name what they can't or won't change.

## Notes
docs/design/ark-move.md, "Rules that name the server" and "Repositories that install the tools as packages". ARK-24, ARK-50. Touches `packages/ledger/src/surfaces/doctor.ts` and ark's `doctor`.

## Done when
- Each permission rule for `mcp__adr__…`, `mcp__issues__…`, `@adr/…` or `@issues/…` in the settings they read is named with its file, a deny rule first, and the note says to look in personal settings too
- A dependency on the old packages is named with the swap, for npm and for pnpm
- `ark doctor --fix-clone` moves a clone's hooks and merge drivers, and through `adr` or `issues` it does the same with a note
- `doctor` lists the kinds it found, and a pin older than itself as a gap that doesn't fail
