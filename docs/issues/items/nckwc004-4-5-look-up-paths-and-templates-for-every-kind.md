# ark-package/4.5 Look up paths and templates for every kind

## Goal
`ark for` and `ark templates`, with `ark_for` and `ark_templates`.

## Notes
docs/design/ark-package.md, "Results". ARK-7, ARK-8, ARK-37. Touches `packages/ark/src/shared/{for,templates}.ts`. What governs a path stays each kind's rule.

## Done when
- `for` returns records with the path and what matched it under `match`, and the same records as `adr for` and `issues for`
- `templates` returns `ark-templates/v1` with each kind's current document under its name
- `--all` on `for`
