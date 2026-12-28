# ark-package/3.5 Add the ark command, with adr and issues as its aliases

## Goal
`ark adr …` and `ark issues …` run the two tools, and the binaries `adr` and `issues` run the same code.

## Notes
docs/design/ark-package.md, "Overview". ARK-2, ARK-9. Touches `packages/ark/src/cli.ts` (new), `package.json`, the binaries' entry files. Suite and shared commands come in phase 4, and `ark` alone prints help until then.

## Done when
- The comparison runs `adr`, `ark adr`, `issues` and `ark issues` and finds no difference but the version
- `ark` with an unknown command exits 2 and names what exists
- `adr`'s start time is no worse than before, with the numbers in the pull request
