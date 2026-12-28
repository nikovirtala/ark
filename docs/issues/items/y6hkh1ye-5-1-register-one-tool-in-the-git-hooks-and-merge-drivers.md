# ark-package/5.1 Register one tool in the git hooks and merge drivers

## Goal
`ark hooks install` leaves one registration, `ark`, and points the clone's two merge drivers at it.

## Notes
docs/design/ark-move.md, "Git hooks and merge drivers" and the worked example "A clone that has the old hooks". ARK-41, ARK-42, ARK-45. Touches `packages/ledger/src/hooks/`, `packages/ledger/src/surfaces/tool-hooks.ts`, ark's `hooks` command, `scripts/git-hooks.mjs`.

- `ark_run` in `shim.ts` looks in `node_modules/.bin`, then the PATH, then npx. For `ark` it skips the PATH, since npm has another package of that name.
- The drivers keep the names `adr-index` and `issues-index`, which `.gitattributes` uses.
- `adr hooks install` and `issues hooks install` do the same, with a note. Today they each register their own.
- Until 6.14, ark's committed session start still runs the 0.12.0 tools, which register adr and issues again. The checks then run twice.
- A 0.12.0 that installs its hooks rewrites the whole shim with its own lookup, `ark`'s line included, and that lookup tries the PATH. So in a clone where an old branch has run, another program named `ark` could be started. Prevent it in how ark's line is written, or show that it can't be prevented and say so in the README.
- `hooks uninstall` and `hooks print` act on the one registration from every name, with a note.

## Done when
- The worked example is a test, with another tool's registration left in place and a second install that changes nothing
- With an `ark` on the PATH that fails, the hooks and drivers don't run it
- The shim after ark's install, then a 0.12.0 install, then ark's again, with a foreign `ark` on the PATH
- A rebase whose only conflict is an `index.md` finishes with the new drivers, for both logs
- A hook manager's snippet (`hooks print`) names `ark`
