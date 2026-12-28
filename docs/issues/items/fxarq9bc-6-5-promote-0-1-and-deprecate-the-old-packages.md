# ark-package/6.5 Promote 0.1 and deprecate the old packages

## Goal
`latest` moves to ark's first release, and adr, issues and ledger point to it.

## Notes
docs/design/ark-move.md, "Version and release". ARK-28, ARK-44. The owner's part: running `promote.yml`, and three `npm deprecate` commands. Before it, no open issue names a problem with the version in the ring. The first release can't be moved back to anything but the placeholder, so a bad 0.1.0 is answered with 0.1.1.

This is a run and not a pull request. The steps go on this issue, and ark's next pull request closes it.

## Done when
- `promote.yml` passed its checks and moved the tag
- `npm view @nikovirtala/ark dist-tags` shows `latest` on the version the ring ran
- `npm view @nikovirtala/adr deprecated`, and the same for issues and ledger, name `@nikovirtala/ark`
