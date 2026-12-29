# Releasing

Packages are versioned independently with [Changesets](https://github.com/changesets/changesets) and published to npm from GitHub Actions ([release.yml](.github/workflows/release.yml)) with npm trusted publishing and provenance. No `NPM_TOKEN` secret is used.

## Channels

A release goes through two npm dist-tags (ADR-0029):

- **`next`** is where a release lands. [release.yml](.github/workflows/release.yml) publishes every package to `next`, and only there. Someone who wants a release before it is promoted installs `@nikovirtala/<package>@next`.
- **`latest`** is what `npm install` and `@latest` resolve, and it stays on the version it has until a person starts [promote.yml](.github/workflows/promote.yml) to move it.

The publish plan carries the tag, and the pinned Changesets actions have no input for one. So the pack job writes the plan with [scripts/release-next.mjs](scripts/release-next.mjs) (`plan`), and the publish job runs `release-next.mjs guard` on the pack folder right before it publishes. The guard stops the job unless every entry in the plan is for `next`. An empty plan passes. When nothing is to be released, `select-mode` picks neither `version` nor `publish`, so `pack`, `publish` and `self-update` are skipped and the run's page shows no deployment to `release`. If the job fails at "Refuse a publish that isn't to next", its log names each package and the tag its plan has, and nothing was published. Don't set `latest` by hand to get around it; find out why the plan has another tag.

## Flow

**adr and issues aren't released from `main`.** Since ark-package/3.2, adr's code is in the private package `@nikovirtala/ark` and issues depends on it, so `@nikovirtala/adr` and `@nikovirtala/issues` stay at 0.12.0 on npm until ark's first release (ark-package/6.3). `.changeset/config.json` ignores `@nikovirtala/issues`, so that Changesets can read the workspace, and `scripts/check-changesets.mjs` (run by `pnpm lint` and as the first step of `release.yml`) fails with the changeset, the package and the reason when a changeset names adr, issues or any other package that can't be released. `@nikovirtala/ark` stands at adr's version, 0.12.0, so that adr goes on naming the release on npm in the pins it writes; being private, it is never versioned, tagged or published (`privatePackages` in `.changeset/config.json`), and ark-package/6.3 sets its first released version, 0.1.0. A push to `main` without a changeset releases nothing and stays green. `@nikovirtala/deployment` releases as before.

1. With a change that should be released, run `pnpm changeset`, pick the packages and bump types, and commit the generated file.
2. When that reaches `main`, the release workflow opens or updates the **"chore: version packages"** PR, which bumps versions, writes changelogs and deletes the consumed changesets.
3. Merging the version PR publishes the bumped public packages to npm under the dist-tag `next`, with provenance, and creates their git tags and GitHub releases. `latest` doesn't move. A package that npm doesn't have yet goes to `next` as well. The `publish` job runs in the GitHub environment `release` (setup, step 8), which only `main` may deploy to and which has no reviewer, so the merge is the approval and nothing else is clicked. A package that has no trusted publisher at that moment isn't published (Troubleshooting, "No trusted publisher"), so check them before merging: `npm trust list @nikovirtala/<package>` for every package in the version PR. The packages it publishes are those whose `package.json` it changes: `gh pr diff <number> --name-only | grep package.json`. After the publish, `self-update` runs and opens no pull request unless `adr` or `issues` was published (`scripts/bump-ark-pins.mjs` prints `no pin changed`). Provenance shows (it can take a few minutes after the publish) with `npm view @nikovirtala/<package>@<version> dist.attestations.provenance.predicateType`, which prints `https://slsa.dev/provenance/v1`, and the attestation names `.github/workflows/release.yml` on `refs/heads/main` and the run's address (`https://registry.npmjs.org/-/npm/v1/attestations/@nikovirtala%2f<package>@<version>`).
4. Moving `latest` is a separate step, and only a person starts it: [promote.yml](.github/workflows/promote.yml). It runs on `main` only (a run started on another branch fails with a sentence that says so), and one run at a time. Its first job runs the checks and can only read the repository. Its second job moves the tag with `npm dist-tag add`, under a trusted publisher that has "Allow npm dist-tag" and not "Allow npm publish" (`promote.yml` can't publish; it never stages either). It runs in the environment `promote`, which only `main` may deploy to and which waits for the owner's approval, so a branch with an edited copy of the workflow can't get a token and nobody moves `latest` without the owner's click.

   **Promote** a version that is on `next`. Look at what `next` and `latest` name (`next` is the new version, `latest` the old one), and ask the ring for its one line (below):

   ```sh
   npm dist-tag ls @nikovirtala/<package>
   gh workflow run promote.yml -f package=<package> -f version=<version> -f direction=promote \
     -f ring_note="<one line on how the ring used the version>"
   ```

   `package` is `adr`, `issues`, `deployment` or `ark` (the name without `@nikovirtala/`), and `version` is the exact version that `next` names. Promote refuses unless the version exists, is what `next` names now, isn't deprecated or a prerelease, and is newer than `latest`. For `adr`, `issues` and `ark` it also refuses unless every entry for the package in the ring repository's `.mcp.json` and `.kiro/settings/mcp.json`, on its default branch, runs `@nikovirtala/<package>@next`, with at least one entry in the two files, and unless `ring_note` isn't empty (ADR-0031). The ring is named in [factory.toml](factory.toml). Until kiro-remote's entries run `@next` instead of `0.12.0`, promoting `adr` or `issues` is refused, and the message says what to change where. `deployment` has no ring and needs no note.

   **Move back** to an earlier release when a promoted one is bad:

   ```sh
   gh workflow run promote.yml -f package=<package> -f version=<previous> -f direction=move-back
   ```

   Move back refuses unless the version was published, isn't deprecated, isn't `0.0.0` or a prerelease, and is older than `latest`. It asks nothing about the ring and its `check` job installs and builds nothing, so it works when `main` is broken. Every promotion's summary prints the command that moves `latest` back.

   **Then deprecate the bad version.** `next` still names it after a move back, and the next promotion would take it. Deprecate it with your own npm login (`promote.yml` can't, and shouldn't):

   ```sh
   npm deprecate @nikovirtala/<package>@<bad-version> "<what is wrong>, use <previous>"
   ```

   From then on promote refuses that version at `not-deprecated`, and so does a move back to it. The next release goes to `next` and replaces it there.

   Don't deprecate a version that is good and is only moved back to rehearse the way back, as the first release through `promote.yml` does (ark-package/2.3): the move's summary prints the command all the same. A deprecated version can't be promoted again, so promote that version again instead, which needs it to still be on `next`.

   **Watch the run, and approve it.** `gh run list --workflow promote.yml --limit 1` shows it, `gh run watch <run-id>` follows it (the id is in the list), and `gh run view <run-id> --log` prints it again. The summary on the run's page has the same text. A run goes like this:

   1. The `check` job runs and prints its checks. A move back takes about a minute less than a promotion, which installs and builds the workspace for the list of issues. A refusal ends the run here.
   2. The `move` job then shows **Waiting** with "Review pending deployments" on the run's page, and `gh run watch` stops updating. Nothing has moved. Read the `check` job's output first: the ring's line and the open issues.
   3. Approve it on the run's page (**Review deployments** → tick `promote` → **Approve and deploy**), or with `gh`:

      ```sh
      RUN=$(gh run list --workflow promote.yml --limit 1 --json databaseId --jq '.[0].databaseId')
      ENV_ID=$(gh api repos/nikovirtala/ark/actions/runs/$RUN/pending_deployments --jq '.[0].environment.id')
      gh api --method POST repos/nikovirtala/ark/actions/runs/$RUN/pending_deployments \
        -F "environment_ids[]=$ENV_ID" -f state=approved -f comment="checks read"
      ```

      To refuse, use `-f state=rejected` (or `gh run cancel $RUN`). The run holds the one place in the queue while it waits, so a later run waits behind it: approve, reject or cancel it, and don't leave it for days.
   4. The job then reads the registry once more, moves the tag, and waits for `latest` to show it.

   - The `check` job prints one line per check, `ok` or `REFUSED <check>: <what to do>`, and every check runs, so one run shows all the reasons. A check that can't get its answer (registry or GitHub not reachable, a file it can't read) refuses. For a promotion it then prints the ring's line and the open issues that name the package or the version; these don't refuse, and a person judges them.
   - The `move` job prints `Moved latest of @nikovirtala/<package> from <from> to <to>` and the command that moves it back. If the registry doesn't show the version within two minutes it fails with `latest still names …` although npm accepted the write. Read `npm dist-tag ls @nikovirtala/<package>`, and when it names the version, re-run the failed job (`gh run rerun <run-id> --failed`, which asks for the approval again): it sees that the tag moved in this run, reports the move and gives the outputs a job after it needs. Don't start a new run for that.
   - If the job fails at `npm dist-tag add`, the log has npm's reason (its `oidc` lines) and what to check.
   - A move to the version that `latest` already names changes nothing and ends green.

   **If the workflow can't run** (npm or GitHub is down, or the trusted publisher isn't set up yet), a person signed in to npm with an account that can publish the package moves the tag from any shell, and npm asks for a one-time password when the account has two-factor authentication:

   ```sh
   npm dist-tag ls @nikovirtala/<package>
   npm dist-tag add @nikovirtala/<package>@<version> latest
   npm dist-tag add @nikovirtala/<package>@<previous> latest
   ```

   The first command shows `next` and `latest`, the second promotes, the third moves back.

   None of the checks above run then, so make them yourself.

Only packages with changesets are bumped; there are no fixed or linked groups. A package marked `"private": true` would never be versioned or published; none is now.

The version PR is opened with `GITHUB_TOKEN`. GitHub then creates its CI run held, in an approval-required state (`action_required`, with no jobs), and the pull request shows **Approve workflows to run** ([GitHub's documentation](https://docs.github.com/en/actions/using-workflows/triggering-a-workflow)). `main` requires `check` and `lint, build and verify`, for admins too, so the version PR can't be merged before someone starts that run. The earlier version PRs (#152, #156, #162) show it: attempt 1 held, attempt 2 started by the owner minutes later. Find the run by the head commit of the pull request, start it, and follow it:

```sh
SHA=$(gh api repos/nikovirtala/ark/pulls/<number> --jq .head.sha)
RUN=$(gh run list --workflow ci.yml --commit "$SHA" --json databaseId --jq '.[0].databaseId')
gh run rerun "$RUN"
gh run watch "$RUN" --exit-status
```

The page's button is the other way, and the one GitHub documents: on the pull request, **Approve workflows to run**. GitHub's documentation doesn't say that `gh run rerun` starts a held run; if it answers with an error, use the button. Merge nothing else into `main` between these checks and the merge of the version PR: `release.yml` runs on every push to `main` and rewrites the version branch, and the new head commit gets a new held run. An empty commit on the version branch is the last resort. It would land on `main` with the rebase and merge, `release.yml` overwrites it when `main` moves, and CI lints it, so give it a Conventional subject, such as `git commit --allow-empty -m "ci: run checks on the version pull request"`.

## One-time setup

1. **Placeholder publish.** npm can only configure a trusted publisher on a package that exists. From an empty temporary directory (not this repo), logged in to npm with your own account:

   ```sh
   cat > package.json <<'JSON'
   {"name":"@nikovirtala/ledger","version":"0.0.0","description":"placeholder","license":"MIT","repository":{"type":"git","url":"git+https://github.com/nikovirtala/ark.git"}}
   JSON
   npm publish --access public
   npm deprecate @nikovirtala/ledger@0.0.0 "placeholder, use 0.1.0 or later"
   ```

   The `npm deprecate` line is optional.

   Since a release goes to `next`, the placeholder stays on `latest` until the first release is promoted (Flow, step 4). `npm install @nikovirtala/ledger` gets the placeholder until then.

2. **Trusted publisher for `release.yml`**, for each of `@nikovirtala/adr`, `@nikovirtala/issues`, `@nikovirtala/ledger` and `@nikovirtala/deployment`. It names exactly: organization or user `nikovirtala`, repository `ark`, workflow filename `release.yml`, environment `release`, and **"Allow npm publish"** on (new configurations default to stage-only, and Changesets doesn't support staged publishing). The configuration is bound to the file name, so renaming `release.yml` breaks publishing. A configuration can't be edited, and it expires if it hasn't published within two days ([npm's documentation](https://github.com/npm/documentation/blob/main/content/packages-and-modules/securing-your-code/trusted-publishers.mdx)). So add one right before the version PR that publishes the package is merged, not earlier, and add it after step 8. A configuration that names no environment must not exist, because a branch that drops the `environment:` line from its copy of `release.yml` could then publish.

   ```sh
   npm trust github @nikovirtala/<package> --file release.yml --repo nikovirtala/ark --env release --allow-publish
   ```

   `npm trust` needs npm 11.15.0 or later: 11.14.1 has no `--allow-publish`, 11.15.0 has every flag used here (`--file`, `--repo`, `--env`, `--allow-publish`, `--id`), and the output below is that of 12.2.3. Node 24 may bring an older npm, so run `npm --version` first, and `npm install --global npm@12.2.3` when it is older. Run the command in a terminal, signed in with `npm login` as an owner of the package, with two-factor authentication on the account (a token that bypasses it doesn't work for `npm trust`). It prints what it will create (`package`, `file`, `repository`, `environment: release`, `permissions: publish`), asks `Do you want to proceed? (y/N)`, asks for the second factor (a link to open, or `Enter OTP:`), and prints the new entry. In a script or pipe npm can't ask and stops with `EOTP`. The same fields are in npmjs.com → the package → Settings → Trusted publisher → GitHub Actions. Check it with `npm trust list @nikovirtala/<package>`, which needs the same sign-in (signed out it stops with `E401 … Bearer token authorization is required`) and prints one block per configuration, each as lines (`type`, `id`, `file`, `repository`, `environment` when there is one, `permissions`):

   ```text
   type: github
   id: <uuid>
   file: release.yml
   repository: nikovirtala/ark
   environment: release
   permissions: publish
   ```

3. **Optional:** Settings → Publishing access → "Require two-factor authentication and disallow tokens".
4. **GitHub Actions.** Repository Settings → Actions → General: enable "Allow GitHub Actions to create and approve pull requests", so the release workflow can open the version PR.
5. **Merging.** Settings → General → Pull Requests: allow only "Rebase and merge" (linear history, see [AGENTS.md](AGENTS.md)). Optionally protect `main` and require the CI `check` job.
6. Placeholders for `@nikovirtala/adr` and `@nikovirtala/issues` were published on 2026-10-22 (version 0.0.0, deprecated), so step 1 is already done for them. When a package drops `"private": true`, do step 2 for it right before merging the first version PR that publishes it, and publish its placeholder first (step 1) so that `latest` has a version while the first release is on `next` only. `@nikovirtala/deployment` has its placeholder (0.0.0) and 0.1.0, with `latest` on 0.1.0, so it needs no placeholder. The old trusted publishers, the ones for `release.yml` without an environment, were revoked on 29 December 2026 for `adr`, `issues`, `ledger` and `deployment` (?179), so none of them has one now, and step 2 and step 9 are done for a package right before the version PR that publishes it is merged.

7. **The GitHub environment `promote`.** The `move` job of `promote.yml` runs in it. npm's trusted publisher can't name a branch, so without the environment a branch with an edited copy of the workflow, started by hand, could ask npm for a token and move `latest` with none of the checks. The environment lets only `main` deploy to it, and makes the owner approve each run, including his own. Run these once, as a repository admin, with `gh` signed in (checked against GitHub's REST documentation for [environments](https://docs.github.com/en/rest/deployments/environments#create-or-update-an-environment) and [deployment branch policies](https://docs.github.com/en/rest/deployments/branch-policies#create-a-deployment-branch-policy)):

   ```sh
   OWNER_ID=$(gh api users/nikovirtala --jq .id)
   gh api --method PUT repos/nikovirtala/ark/environments/promote --input - <<JSON
   {"prevent_self_review": false,
    "reviewers": [{"type": "User", "id": $OWNER_ID}],
    "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
   JSON
   gh api --method POST repos/nikovirtala/ark/environments/promote/deployment-branch-policies -f name=main -f type=branch
   ```

   The first call creates the environment (or updates it), with `nikovirtala` as the required reviewer, who may approve his own run (`prevent_self_review` false), and with deployments limited to branches that match a list of names. The second call puts `main` on that list. Each prints the environment or the policy as JSON. Then check all three with one command:

   ```sh
   gh api repos/nikovirtala/ark/environments/promote --jq '[.protection_rules[] | select(.type == "required_reviewers") | {prevent_self_review, reviewers: [.reviewers[].reviewer.login]}], .deployment_branch_policy' && gh api repos/nikovirtala/ark/environments/promote/deployment-branch-policies --jq '.branch_policies[] | "\(.type) \(.name)"'
   ```

   It must print the reviewer `nikovirtala` with `"prevent_self_review":false`, `{"protected_branches":false,"custom_branch_policies":true}`, and the line `branch main`. If a part is missing, run the call for it again. On the web the same settings are at Settings → Environments → `promote`: "Required reviewers", "Prevent self-review" off, and "Deployment branches and tags" set to "Selected branches and tags" with `main`.

8. **The GitHub environment `release`.** The `publish` job of `release.yml` runs in it. npm's trusted publisher can't name a branch, so the environment is what keeps a run of an edited copy of the file on another branch from getting a token. It lets only `main` deploy to it and has no required reviewer, because merging the version PR is the approval. Create it before `release.yml` names it: GitHub creates an environment that a workflow names and that doesn't exist, with no rule at all ([GitHub's documentation](https://github.com/github/docs/blob/main/content/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments.md)). As a repository admin, with `gh` signed in:

   ```sh
   gh api --method PUT repos/nikovirtala/ark/environments/release --input - <<'JSON'
   {"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
   JSON
   gh api --method POST repos/nikovirtala/ark/environments/release/deployment-branch-policies -f name=main -f type=branch
   ```

   Each prints JSON. Then check with one command:

   ```sh
   gh api repos/nikovirtala/ark/environments/release --jq '{reviewers: ([.protection_rules[] | select(.type == "required_reviewers")] | length), deployment_branch_policy} | tojson' && gh api repos/nikovirtala/ark/environments/release/deployment-branch-policies --jq '.branch_policies[] | "\(.type) \(.name)"'
   ```

   It must print exactly `{"deployment_branch_policy":{"custom_branch_policies":true,"protected_branches":false},"reviewers":0}` and `branch main`. On the web: Settings → Environments → `release`, "Selected branches and tags" with `main`, no required reviewers.

9. **Second trusted publisher, for `promote.yml`.** Do this once for each of `@nikovirtala/adr`, `@nikovirtala/issues` and `@nikovirtala/deployment`, whose packages exist already, after step 7. This one moves dist-tags and isn't given the right to publish, so it is a configuration of its own next to the one for `release.yml` (ADR-0029); a package can have several (up to ten). If npm refuses a second configuration (its CLI documentation speaks of one per package, and the [GitHub changelog of 3 September 2026](https://blog.github.com/changelog/2026-09-03-multiple-trusted-publishing-configurations-for-npm/) and npm's web documentation of several), it ends with an `npm error` from the registry and creates nothing: comment on j60dfcts with the text. `@nikovirtala/ark` comes in task 6.3, when it has a package.

   `npm trust github` has no flag for dist-tags in npm 12.2.3 (the latest on 28 December 2026; it has `--allow-publish` and `--allow-stage-publish`), so use npmjs.com. Run `npm trust github --help` in a newer npm first: if it lists a dist-tag flag, `npm trust github @nikovirtala/<package> --file promote.yml --repo nikovirtala/ark --env promote` with that flag, and without `--allow-publish`, does the same (check the name of the environment flag in its help). Then, for each package, on npmjs.com:

   1. Sign in as an owner of the package, and open `https://www.npmjs.com/package/@nikovirtala/<package>`, then **Settings**.
   2. Find the **Trusted publisher** section. It may show the one for `release.yml` (step 2). Don't change it. Click **Add trusted publisher** and choose **GitHub Actions** (npm may show the provider buttons again).
   3. The form asks for the fields below. Type exactly:
      - **Organization or user:** `nikovirtala`
      - **Repository:** `ark`
      - **Workflow filename:** `promote.yml` (the name only, with `.yml`, not the path)
      - **Environment name:** `promote`
      - **Allowed actions:** `npm stage publish` is always allowed and has no box. Leave **Allow npm publish** unchecked. Check **Allow npm dist-tag**, which is off by default. A staged publish needs a maintainer's approval with two-factor authentication on npm, so this configuration still can't publish a version by itself, and `promote.yml` never stages one.
   4. Save. npm may ask for your password or a one-time code. It doesn't check the values, so read the saved configuration back: workflow `promote.yml`, environment `promote`, **Allow npm dist-tag** on, **Allow npm publish** off.
   5. Repeat for the other two packages.

   `npm trust list @nikovirtala/<package>` then prints one block per configuration. `npm trust` labels `createPackage` as `publish` and `createStagedPackage` as `stage publish`, and prints any other permission as the registry names it (npm 12.2.3, `lib/trust-cmd.js`). So the one for `release.yml` must show `environment: release` and `permissions: publish` (an entry that also lists `stage publish` is fine), and the one for `promote.yml` must show `environment: promote` and `manageDistTags` among its permissions, and no `publish` apart from `stage publish`. An entry that lists `publish` and `manageDistTags` together is the old, too wide kind (it can publish and move `latest`): revoke it with `npm trust revoke @nikovirtala/<package> --id=<id>` and add the two again. If npm refuses the second configuration, leave the one for `release.yml` and move the tags by hand ("If the workflow can't run" above), or revoke the one for `release.yml` after its publish and add the one for `promote.yml` then; the release and the promotion are separate runs, so one configuration at a time is enough for a single release.

   A new configuration expires after two days without a successful publish, and npm doesn't say whether a dist-tag move validates one that can't publish. So create these right before the first promotion. When the promotion follows the publish on the same day, as in the first release through `promote.yml` (ark-package/2.3), add it together with the one for `release.yml`: both are then well inside the two days, and a refusal of a second configuration shows before anything is published. Don't add it days ahead: its two days run from its creation, and nothing renews it before the first promotion. If a run says the configuration is expired or not found, delete it and add it again.

   Nothing tests the permission before the first real run (a move to the version that `latest` already names doesn't call npm). If the `move` job fails at `npm dist-tag add`, see Troubleshooting.

## Troubleshooting

- **No trusted publisher (`ENEEDAUTH` or 404 at "Publish packages"):** the package has no configuration that names `nikovirtala/ark`, `release.yml` and the environment `release` with `permissions: publish`, or it expired, or `repository.url` in its `package.json` isn't `git+https://github.com/nikovirtala/ark.git`. `npm trust list @nikovirtala/<package>` shows what is there; one with no environment doesn't count. Nothing of that package was published. What else happened depends on the order: Changesets publishes in chunks ordered by dependency (`ledger`, then `adr`, then `issues`; `deployment` depends on none) and stops after the first chunk with a failure. So with no configuration for `ledger` or `adr`, the packages that depend on it aren't tried at all, and a package in an earlier chunk is already published, with its tag. The `self-update` job doesn't run.

  Add the missing configurations (setup, step 2), then run the failed job again. It needs no approval. Look at the run before you rerun it: `gh run view "$RUN"` names the release.

  ```sh
  RUN=$(gh run list --workflow release.yml --status failure --limit 1 --json databaseId --jq '.[0].databaseId')
  gh run view "$RUN"
  gh run rerun "$RUN" --failed
  gh run watch "$RUN"
  ```

  The rerun skips what the first attempt published (Changesets counts an `already published` error as done: `failed:already-done` in `@changesets/cli` 3.2.0, `dist/publish.mjs`), publishes the rest and runs `self-update`. That job bumps ark's pins only for what the rerun published, because `published-packages` lacks the rest. So when the first attempt published `adr` or `issues` (the only two packages with a pin), bump their pins yourself, in a pull request, after the rerun's self-update pull request is merged (until ADR-0038's move of that job in 6.14 changes it):

  ```sh
  PUBLISHED_PACKAGES='[{"name":"@nikovirtala/adr","version":"<version>"},{"name":"@nikovirtala/issues","version":"<version>"}]' node scripts/bump-ark-pins.mjs
  pnpm build
  pnpm exec adr init --setup --no-commit
  pnpm exec issues init --setup --no-commit
  ```

  List only the packages the first attempt published, with the versions from the version PR.
- **The `publish` job is refused the environment `release`:** the run isn't on `main`, or the environment's deployment branches don't list `main`. Run the check in setup, step 8.
- If the settings are right and pnpm's native publish still fails the OIDC exchange, set `script: pnpm exec changeset publish --tag next` on the publish step in `release.yml`. Keep `--tag next`: with `script`, the action ignores the pack folder and the CLI makes its own plan, so the guard, which reads the pack folder, doesn't cover that path, and without the tag the packages go to `latest`.
- **`promote.yml` refuses:** each line that starts with `REFUSED` names the check and what to do. Nothing moved. The `ring-runs-next` check reads kiro-remote's `.mcp.json` and `.kiro/settings/mcp.json` from its default branch, so a change there counts only once it is merged.
- **The `move` job fails at `npm dist-tag add`:** check that the configuration for `promote.yml` exists on that package, names `nikovirtala/ark`, `promote.yml` and the environment `promote` exactly, hasn't expired and has **Allow npm dist-tag** checked. The job needs npm 11.21.0 or later, which the workflow installs at an exact version, and `id-token: write`, which only its `move` job has.
