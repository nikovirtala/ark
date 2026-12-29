# Bind release.yml's npm identity to main with a GitHub environment

## Goal
A branch with an edited release.yml that runs on its own push can publish a package to npm. Make that impossible, with the remedy that promote.yml uses.

## Notes
Found while building ?130 (review of #175). What is so, by reading the files and npm's docs (https://docs.npmjs.com/trusted-publishers): the `publish` job of release.yml has `id-token: write` and `contents: write`, no `environment`, and its only guard is `if: github.repository == 'nikovirtala/ark'`. Its trigger, `push` to `main`, is read from the file of the pushed commit, so a branch whose release.yml says `branches: ['**']` runs on its own push. npm's trusted publisher is configured with organization, repository, workflow file name and an optional environment name, and no branch, so its token exchange accepts that run when the file name is release.yml and "Allow npm publish" is on. Not tried against npm: that would publish. The remedy is the one ?130 applied to promote.yml: a GitHub environment (for example `release`) whose deployment branches are limited to main, named on the publish job (`environment: release`) and typed into the trusted publisher at npm. A required reviewer would stop the automatic release on each merge, so the environment gets the branch limit and no reviewer unless the owner wants one. The owner's steps are the `gh api` commands of RELEASING.md step 7, for the new environment name, and the environment name in the existing trusted publisher of each published package, which can't be edited and has to be recreated (RELEASING.md, One-time setup). ADR-0029 governs the workflow.

### The owner's steps

Both halves are needed: the environment alone doesn't help while a trusted publisher without an environment exists, because a branch can drop the `environment:` line from its copy of the file. This is the order in which nothing breaks between two steps. It happens once. RELEASING.md describes the state that results (setup, steps 2, 8 and 9).

Not settled: whether npm's trusted publisher that names no environment accepts the token of a job that has one. npm's documentation calls the field optional and says no more ([npm's documentation](https://github.com/npm/documentation/blob/main/content/packages-and-modules/securing-your-code/trusted-publishers.mdx)), and finding out means publishing. The order works either way: if it accepts, releases go on until step 4; if it doesn't, a release between the merge and step 5 fails at "Publish packages", publishes nothing and is run again (RELEASING.md, Troubleshooting).

`npm trust` needs a terminal, `npm login` as an owner of the package, two-factor authentication on the account, and npm 11.15.0 or later: 11.14.1 has no `--allow-publish`, and 11.15.0 has every flag used here (checked with `--dry-run`; the output shown is that of 12.2.3, read in [lib/commands/trust/](https://github.com/npm/cli/tree/v12.2.3/lib/commands/trust) and [lib/trust-cmd.js](https://github.com/npm/cli/blob/v12.2.3/lib/trust-cmd.js)). Even `npm trust list` is refused with `E401 … Bearer token authorization is required` when nobody is signed in. `revoke` and `github` ask for the second factor (the page that opens offers to skip it for five minutes, which covers all four packages).

**Before the merge**

1. Create the environment `release`, limited to `main`, with no reviewer, and check it (the commands of RELEASING.md, setup, step 8):

   ```sh
   gh api --method PUT repos/nikovirtala/ark/environments/release --input - <<'JSON'
   {"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
   JSON
   gh api --method POST repos/nikovirtala/ark/environments/release/deployment-branch-policies -f name=main -f type=branch
   gh api repos/nikovirtala/ark/environments/release --jq '{reviewers: ([.protection_rules[] | select(.type == "required_reviewers")] | length), deployment_branch_policy} | tojson' && gh api repos/nikovirtala/ark/environments/release/deployment-branch-policies --jq '.branch_policies[] | "\(.type) \(.name)"'
   ```

   He sees the environment as JSON, then the policy as JSON (`"name":"main","type":"branch"`), then exactly these two lines:

   ```text
   {"deployment_branch_policy":{"custom_branch_policies":true,"protected_branches":false},"reviewers":0}
   branch main
   ```

   Works: everything; the merged file isn't there yet, so nothing uses the environment. Doesn't work: nothing is protected yet.

**After the merge**

2. Merge the pull request (rebase and merge). If no changeset waits, nothing is released: the `publish` job is skipped, and with it the `pack` job, so the run's page shows no deployment to `release`; if a changeset waits, the version PR is opened or updated and the job doesn't run either. The job runs in `release` only for the merge of a version PR. Works: a release, if npm accepts the token of a job with an environment at a configuration that has none (see above). Doesn't work: the gap is open, since a branch that drops the `environment:` line can still publish. If a release fails now at "Publish packages" with `ENEEDAUTH` or 404, nothing was published: do steps 4 and 5 for its packages and rerun the job (RELEASING.md, Troubleshooting).

3. Check npm, sign in, and look at the whole list of each package. Listing changes nothing:

   ```sh
   npm --version
   npm install --global npm@12.2.3
   npm login
   npm whoami
   npm trust list @nikovirtala/adr
   npm trust list @nikovirtala/issues
   npm trust list @nikovirtala/ledger
   npm trust list @nikovirtala/deployment
   ```

   Run the `npm install` line only when `npm --version` printed less than 11.15.0. He sees one block per configuration, and a package that also has the one for `promote.yml` shows two:

   ```text
   type: github
   id: 3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b
   file: release.yml
   repository: nikovirtala/ark
   permissions: publish
   ```

   The one to remove has `file: release.yml`, `repository: nikovirtala/ark` and no `environment` line. Note its `id`. A package with none prints `No trust configurations found for package (…)`. An entry for `promote.yml` stays. Stop and revoke nothing when an entry looks different (no `file:` line, other field names, a table or JSON) or when two entries fit: nobody has seen the real registry's answer, only npm's source and a stand-in registry. Then delete the `release.yml` configuration without an environment on npmjs.com (package → Settings → Trusted publisher), and say what the lists looked like in a comment on this issue. Works and doesn't work: unchanged.

4. Remove the old configuration of all four packages, which closes the gap. One command at a time, each with the id noted in step 3:

   ```sh
   npm trust revoke @nikovirtala/adr --id=<id>
   npm trust revoke @nikovirtala/issues --id=<id>
   npm trust revoke @nikovirtala/ledger --id=<id>
   npm trust revoke @nikovirtala/deployment --id=<id>
   ```

   After the second factor he sees (npm prints the id in full):

   ```text
   Attempting to revoke trusted configuration for package @nikovirtala/adr with id <id>
   Revoked trusted configuration for package @nikovirtala/adr with id <id>
   ```

   Then he lists the package again with the command of step 3: no entry with `file: release.yml` and no environment is left, and the one for `promote.yml` is. Works: `promote.yml`, installing, and a publish with his own login. Doesn't work: publishing from `release.yml` for these four, until step 5. A release fails at "Publish packages" and publishes nothing. That is the closed gap: with no configuration for the file, no branch can publish either.

5. Right before the version PR that publishes a package is merged, add its configuration (a new one expires after two days without a publish, and the first publish validates it). Check the packages in the version PR first (`gh pr diff <number> --name-only | grep package.json` lists the `package.json` files it changes, and so the packages it publishes), then run the line of each. `npm --version` must still be 11.15.0 or later:

   ```sh
   npm trust github @nikovirtala/adr --file release.yml --repo nikovirtala/ark --env release --allow-publish
   npm trust github @nikovirtala/issues --file release.yml --repo nikovirtala/ark --env release --allow-publish
   npm trust github @nikovirtala/ledger --file release.yml --repo nikovirtala/ark --env release --allow-publish
   npm trust github @nikovirtala/deployment --file release.yml --repo nikovirtala/ark --env release --allow-publish
   ```

   He sees what will be created (`package`, `file: release.yml`, `repository: nikovirtala/ark`, `environment: release`, `permissions: publish`), `Do you want to proceed? (y/N)`, the second factor, and `Trust configuration created successfully for … with the following settings:` with the new entry. `npm trust list @nikovirtala/<package>` must show `environment: release` and `permissions: publish`. Then merge the version PR: it publishes to `next`. Works: everything for that package. Doesn't work: a package of the same release whose configuration isn't there yet. Its publish fails, and so does the publish of every package that depends on it (RELEASING.md, Troubleshooting).

## Done when
The publish job runs in an environment that only main may deploy to; RELEASING.md describes both environments and both trusted publishers; the owner's steps (these Notes) are done, so that no trusted publisher for release.yml without the environment exists for adr, issues, ledger and deployment, shown by `npm trust list`, and RELEASING.md says how to add the one with the environment right before a package's next release; and a ledger test fails when a job with `id-token: write` in release.yml has no environment.
