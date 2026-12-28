# ark-package/4.6 Link and unlink records of any kind

## Goal
`ark link`, `ark unlink`, `ark_link` and `ark_unlink` check the declaration of 1.4 and write through the starting kind.

## Notes
docs/design/ark-package.md, "Links". ARK-7, ARK-13, ARK-32, ARK-33, ARK-58. Touches `packages/ark/src/shared/link.ts`. The kinds' own `link` commands stay.

- The relation narrows the target before a bare number is ambiguous: with `implements`, `12` is ADR-0012.
- A target with a part is refused, since no relation keeps one yet, and so is every plan (ARK-58), though 4.8 declares it as a target that can be read.

## Done when
- The second worked example is a test: `ark_link` with `implements` writes one event under the issue and returns issues' write document
- A relation that the starting kind doesn't declare toward the target's kind is refused, naming those it does
- `ark link` and `ark_link` refuse `plan:<id>`, with and without a phase, under both relations
- Unlinking a decision is refused, and a server with only adr doesn't list `ark_unlink`
- The attribution and policy of a link are those of the tool it replaces
