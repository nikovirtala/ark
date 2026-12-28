# Settle how many trusted publishers npm allows for one package

## Goal
Make RELEASING.md say one thing about how many trusted publishers a package can have, from what npm shows the owner.

## Notes
Found while writing the owner's steps for ?179. RELEASING.md step 8 says a package can have several trusted publishers (up to ten), as npm's web documentation does (https://github.com/npm/documentation/blob/main/content/packages-and-modules/securing-your-code/trusted-publishers.mdx). The documentation of `npm trust` in npm 12.2.3 says the registry takes one configuration per package and that a second one is an error (https://github.com/npm/cli/blob/v12.2.3/docs/lib/content/commands/npm-trust.md). The two can't both be current. The new steps revoke the old release.yml configuration before adding the new one, which works under both, so nothing is blocked. The owner's `npm trust list @nikovirtala/adr` in step 3 of RELEASING.md settles it: two entries (release.yml and promote.yml) mean several are allowed.

## Done when
RELEASING.md step 8 and the section Binding release.yml to main state the limit that npm's registry applies, with the output of npm trust list that shows it.
