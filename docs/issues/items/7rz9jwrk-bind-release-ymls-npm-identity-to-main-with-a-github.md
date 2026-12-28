# Bind release.yml's npm identity to main with a GitHub environment

## Goal
A branch with an edited release.yml that runs on its own push can publish a package to npm. Make that impossible, with the remedy that promote.yml uses.

## Notes
Found while building ?130 (review of #175). What is so, by reading the files and npm's docs (https://docs.npmjs.com/trusted-publishers): the `publish` job of release.yml has `id-token: write` and `contents: write`, no `environment`, and its only guard is `if: github.repository == 'nikovirtala/ark'`. Its trigger, `push` to `main`, is read from the file of the pushed commit, so a branch whose release.yml says `branches: ['**']` runs on its own push. npm's trusted publisher is configured with organization, repository, workflow file name and an optional environment name, and no branch, so its token exchange accepts that run when the file name is release.yml and "Allow npm publish" is on. Not tried against npm: that would publish. The remedy is the one ?130 applied to promote.yml: a GitHub environment (for example `release`) whose deployment branches are limited to main, named on the publish job (`environment: release`) and typed into the trusted publisher at npm. A required reviewer would stop the automatic release on each merge, so the environment gets the branch limit and no reviewer unless the owner wants one. The owner's steps are the `gh api` commands of RELEASING.md step 7, for the new environment name, and the environment name in the existing trusted publisher of each published package, which can't be edited and has to be recreated (RELEASING.md, One-time setup). ADR-0029 governs the workflow.

## Done when
The publish job runs in an environment that only main may deploy to, the trusted publisher of each published package names it, RELEASING.md has the owner's steps, and a ledger test fails when a job with `id-token: write` in release.yml has no environment.
