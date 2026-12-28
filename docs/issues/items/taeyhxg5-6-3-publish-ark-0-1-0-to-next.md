# ark-package/6.3 Publish ark 0.1.0 to next

## Goal
`@nikovirtala/ark` becomes public with a changeset for 0.1.0, and ledger becomes private.

## Notes
docs/design/ark-move.md, "Version and release". ARK-1, ARK-21, ARK-26, ARK-43, ADR-0034. Touches `packages/{ark,ledger}/package.json`, `.changeset/`, `RELEASING.md`.

The owner's part, with every step in the pull request: the 0.0.0 placeholder, both trusted publishers (a new one expires if it isn't used within two days, so right before the merge), merging this and then the version pull request.

## Done when
- A dry run of the release plan lists `@nikovirtala/ark` 0.1.0 on `next` and nothing else
- ledger, adr and issues can't be published from this repository any more
- The pull request lists the owner's steps in full, with what each page and command shows
- After them, `npm view @nikovirtala/ark dist-tags` shows `next: 0.1.0` and `latest: 0.0.0`, and `npx -y @nikovirtala/ark@next --version` prints 0.1.0
