# Settle how many trusted publishers npm allows for one package

## Goal
Make RELEASING.md say one thing about how many trusted publishers a package can have, from what npm shows the owner.

## Notes
Found while writing the owner's steps for ?179. RELEASING.md step 9 says a package can have several trusted publishers (up to ten), as npm's web documentation and the GitHub changelog of 3 September 2026 do (https://blog.github.com/changelog/2026-09-03-multiple-trusted-publishing-configurations-for-npm/). The documentation of `npm trust` in npm 12.2.3 says the registry takes one configuration per package and that a second one is an error (https://github.com/npm/cli/blob/v12.2.3/docs/lib/content/commands/npm-trust.md). The migration revokes the old release.yml configuration before adding the new one, which works under both. The owner's `npm trust list` of a package with configurations for release.yml and promote.yml settles it: two entries mean several are allowed.

## Done when
RELEASING.md step 9 states the limit that npm's registry applies, with the output of npm trust list that shows it.
