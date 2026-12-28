# ark-package/4.1 Resolve what people write into a record of any kind

## Goal
Each kind declares the forms of ref it accepts, and one resolver tries them all.

## Notes
docs/design/ark-package.md, "Refs". ARK-54, ARK-56, ARK-10, ARK-49. Touches `packages/ark/src/refs.ts` and `src/shared/` (new), each `kind.ts`, `kinds/issues/plan.ts`.

- A form is a pattern and a resolver. The resolver may give a record of another kind, or a record and a part of it, which plans will need.
- Through a kind, a bare number means that kind's, as today.
- Messages that tell a person to write an issue number quote it, `'?12'`, and name the form that needs no quotes. Today that is the hint to unlink a parent in `plan.ts`. It is an allowed difference in the comparison, for ARK-49.
- `src/shared/` gets the table of shared verbs with one module per verb, each registered on the CLI and for MCP but neither shown nor listed. 4.2 to 4.6 each fill in their own file, and 4.9 lists the tools.

## Done when
- `12` in a repository with ADR-0012 and `?12` exits 2 with the text of the worked example
- A test fails when two kinds declare patterns that match the same text
- An example kind with free names refuses `payments` and `adr-12`
- A test finds no message that names an unquoted `?` number in a command
