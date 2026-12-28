# Releasing

Packages are versioned independently with [Changesets](https://github.com/changesets/changesets) and published to npm from GitHub Actions ([release.yml](.github/workflows/release.yml)) with npm trusted publishing and provenance. No `NPM_TOKEN` secret is used.

## Channels

A release goes through two npm dist-tags (ADR-0029):

- **`next`** is where a release lands. [release.yml](.github/workflows/release.yml) publishes every package to `next`, and only there. Someone who wants a release before it is promoted installs `@nikovirtala/<package>@next`.
- **`latest`** is what `npm install` and `@latest` resolve, and it stays on the version it has until a person starts [promote.yml](.github/workflows/promote.yml) to move it.

The publish plan carries the tag, and the pinned Changesets actions have no input for one. So the pack job writes the plan with [scripts/release-next.mjs](scripts/release-next.mjs) (`plan`), and the publish job runs `release-next.mjs guard` on the pack folder right before it publishes. The guard stops the job unless every entry in the plan is for `next`. An empty plan passes, and the run stays green with nothing published. [promote.yml](.github/workflows/promote.yml) (ADR-0029) moves `latest`, forward or back, after its checks (Flow, step 4). It can't publish a package by itself: its trusted publisher isn't given "Allow npm publish", so the most it can do to a package is move dist-tags or stage a version, which npm lets every new trusted publisher do and which a maintainer then has to approve with two-factor authentication. `promote.yml` never stages.

## Flow

1. With a change that should be released, run `pnpm changeset`, pick the packages and bump types, and commit the generated file.
2. When that reaches `main`, the release workflow opens or updates the **"chore: version packages"** PR, which bumps versions, writes changelogs and deletes the consumed changesets.
3. Merging the version PR publishes the bumped public packages to npm under the dist-tag `next`, with provenance, and creates their git tags and GitHub releases. `latest` doesn't move. A package that npm doesn't have yet goes to `next` as well.
4. Moving `latest` is a separate step, and only a person starts it: [promote.yml](.github/workflows/promote.yml). It runs on `main` only (a run started on another branch fails with a sentence that says so), and one run at a time. The workflow's first job runs the checks and can only read the repository. Its second job moves the tag, with `npm dist-tag add`, under a trusted publisher that has "Allow npm dist-tag" and not "Allow npm publish". That job runs in the GitHub environment `promote`, which only `main` may deploy to and which waits for the owner's approval, so a branch with an edited copy of the workflow can't get a token, and nobody moves `latest` without the owner's click. The job reads the registry again after the approval, right before the move, and afterwards until `latest` shows the version.

   **Promote** a version that is on `next`. Look at what `next` and `latest` name, and ask the ring for its one line (below):

   ```sh
   npm dist-tag ls @nikovirtala/<package>   # next is the new version, latest the old one
   gh workflow run promote.yml -f package=<package> -f version=<version> -f direction=promote \
     -f ring_note="<one line on how the ring used the version>"
   ```

   `package` is `adr`, `issues`, `deployment` or `ark` (the name without `@nikovirtala/`), and `version` is the exact version that `next` names. Promote refuses unless the version exists, is what `next` names now, isn't deprecated or a prerelease, and is newer than `latest`. For `adr`, `issues` and `ark` it also refuses unless every entry for the package in the ring repository's `.mcp.json` and `.kiro/settings/mcp.json`, on its default branch, runs `@nikovirtala/<package>@next`, with at least one entry in the two files, and unless `ring_note` isn't empty (ADR-0031). The ring is named in [factory.toml](factory.toml). Until kiro-remote's entries run `@next` instead of `0.12.0`, promoting `adr` or `issues` is refused, and the message says what to change where. `deployment` has no ring and needs no note.

   **Move back** to an earlier release when a promoted one is bad:

   ```sh
   gh workflow run promote.yml -f package=<package> -f version=<previous> -f direction=move-back
   ```

   Move back refuses unless the version was published, isn't deprecated, isn't `0.0.0` or a prerelease, and is older than `latest`. It asks nothing about the ring, and its `check` job installs and builds nothing, so it works when `main` and the rest are broken. Every promotion's summary prints the exact command that moves `latest` back.

   **Then deprecate the bad version.** `next` still names it after a move back, and the next promotion would take it. Deprecate it with your own npm login (`promote.yml` can't, and shouldn't):

   ```sh
   npm deprecate @nikovirtala/<package>@<bad-version> "<what is wrong>, use <previous>"
   ```

   From then on promote refuses that version at `not-deprecated`, and so does a move back to it. The next release goes to `next` and replaces it there.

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

   - The `check` job prints one line per check, `ok` or `REFUSED <check>: <what to do>`, and every check runs, so one run shows all the reasons. A check that can't get its answer (registry or GitHub not reachable, a file it can't read) refuses. After a refusal nothing was moved, and the `move` job doesn't run.
   - For a promotion it then prints the ring's line, and the open issues in ark's log that name the package or the version. These don't refuse: silence from the ring is shown, and a person judges it. Read them before you start the next run.
   - The `move` job prints `Moved latest of @nikovirtala/<package> from <from> to <to>` and the command that moves it back. If the registry doesn't show the version within two minutes it fails with `latest still names …` although npm accepted the write. Read `npm dist-tag ls @nikovirtala/<package>`, and when it names the version, re-run the failed job (`gh run rerun <run-id> --failed`, which asks for the approval again): it sees that the tag moved in this run, reports the move and gives the outputs a job after it needs. Don't start a new run for that.
   - If the job fails at `npm dist-tag add`, the log has npm's reason (its `oidc` lines) and what to check.
   - A move to the version that `latest` already names changes nothing and ends green.

   **If the workflow can't run** (npm or GitHub is down, or the trusted publisher isn't set up yet), a person signed in to npm with an account that can publish the package moves the tag from any shell, and npm asks for a one-time password when the account has two-factor authentication:

   ```sh
   npm dist-tag ls @nikovirtala/<package>                      # next is the new version, latest the old one
   npm dist-tag add @nikovirtala/<package>@<version> latest    # promote
   npm dist-tag add @nikovirtala/<package>@<previous> latest   # move back
   ```

   None of the checks above run then, so make them yourself.

Only packages with changesets are bumped; there are no fixed or linked groups. A package marked `"private": true` would never be versioned or published; none is now.

On every merge of the version PR the publish job checks that nothing goes to `latest`. If it fails at "Refuse a publish that isn't to next", its log names each package and the tag its plan has. Nothing was published then. Don't set `latest` by hand to get around it; find out why the plan has another tag.

The version PR is opened with `GITHUB_TOKEN`, so it doesn't start CI by itself. Re-run CI from the Actions tab, or push an empty commit to the version branch, if a run is needed before merging. CI lints commit messages, so give that commit a Conventional subject, such as `git commit --allow-empty -m "ci: run checks on the version pull request"`.

## One-time setup

1. **Placeholder publish.** npm can only configure a trusted publisher on a package that exists. From an empty temporary directory (not this repo), logged in to npm with your own account:

   ```sh
   cat > package.json <<'JSON'
   {"name":"@nikovirtala/ledger","version":"0.0.0","description":"placeholder","license":"MIT","repository":{"type":"git","url":"git+https://github.com/nikovirtala/ark.git"}}
   JSON
   npm publish --access public
   npm deprecate @nikovirtala/ledger@0.0.0 "placeholder, use 0.1.0 or later"   # optional
   ```

   Since a release goes to `next`, the placeholder stays on `latest` until the first release is promoted (Flow, step 4). `npm install @nikovirtala/ledger` gets the placeholder until then.

2. **Trusted publisher.** On npmjs.com: `@nikovirtala/ledger` → Settings → Trusted publisher → GitHub Actions:
   - Organization or user `nikovirtala`, repository `ark`, workflow filename `release.yml`, no environment.
   - Check **"Allow npm publish"**. New configurations default to stage-only, and Changesets doesn't support staged publishing.
   - A new configuration expires if it doesn't publish within 2 days. Create it right before merging the version PR, or delete and recreate it if it expired.
3. **Optional:** Settings → Publishing access → "Require two-factor authentication and disallow tokens".
4. **GitHub Actions.** Repository Settings → Actions → General: enable "Allow GitHub Actions to create and approve pull requests", so the release workflow can open the version PR.
5. **Merging.** Settings → General → Pull Requests: allow only "Rebase and merge" (linear history, see [AGENTS.md](AGENTS.md)). Optionally protect `main` and require the CI `check` job.
6. Placeholders for `@nikovirtala/adr` and `@nikovirtala/issues` were published on 2026-10-22 (version 0.0.0, deprecated), so step 1 is already done for them. When a package drops `"private": true`, do step 2 for it right before merging the first version PR that publishes it, and publish its placeholder first (step 1) so that `latest` has a version while the first release is on `next` only. `@nikovirtala/deployment` has its placeholder (0.0.0) and 0.1.0, with `latest` on 0.1.0, so nothing is left to do for it.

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

8. **Second trusted publisher, for `promote.yml`.** Do this once for each of `@nikovirtala/adr`, `@nikovirtala/issues` and `@nikovirtala/deployment`, whose packages exist already, after step 7. A package can have several trusted publishers (up to ten), and a configuration can't be edited after it is created. This one moves dist-tags and isn't given the right to publish, so it is a configuration of its own and doesn't touch the one for `release.yml` (ADR-0029). `@nikovirtala/ark` comes in task 6.3, when it has a package.

   `npm trust github` has no flag for dist-tags in npm 12.2.3 (the latest on 28 December 2026; it has `--allow-publish` and `--allow-stage-publish`), so use npmjs.com. Run `npm trust github --help` in a newer npm first: if it lists a dist-tag flag, `npm trust github @nikovirtala/<package> --file promote.yml --repo nikovirtala/ark --env promote` with that flag, and without `--allow-publish`, does the same (check the name of the environment flag in its help). Then, for each package, on npmjs.com:

   1. Sign in as an owner of the package, and open `https://www.npmjs.com/package/@nikovirtala/<package>`, then **Settings**.
   2. Find the **Trusted publisher** section. It shows the configuration for `release.yml` from step 2. Don't change it. Click **Add trusted publisher** and choose **GitHub Actions** (npm may show the provider buttons again).
   3. The form asks for the fields below. Type exactly:
      - **Organization or user:** `nikovirtala`
      - **Repository:** `ark`
      - **Workflow filename:** `promote.yml` (the name only, with `.yml`, not the path)
      - **Environment name:** `promote`
      - **Allowed actions:** `npm stage publish` is always allowed and has no box. Leave **Allow npm publish** unchecked. Check **Allow npm dist-tag**, which is off by default. A staged publish needs a maintainer's approval with two-factor authentication on npm, so this configuration still can't publish a version by itself, and `promote.yml` never stages one.
   4. Save. npm may ask for your password or a one-time code. It doesn't check the values, so read the saved configuration back: workflow `promote.yml`, environment `promote`, **Allow npm dist-tag** on, **Allow npm publish** off. The `release.yml` configuration must still show **Allow npm publish** on.
   5. Repeat for the other two packages.

   npm's documentation says a new configuration expires if it has no successful publish within two days, and doesn't say whether a dist-tag move validates a configuration that can't publish. So create these right before the first promotion, and if a run says the configuration is expired or not found, delete it and add it again.

   Nothing tests the permission before the first real run (a move to the version that `latest` already names doesn't call npm). If the `move` job fails at `npm dist-tag add`, its log has npm's reason and what to check: **Allow npm dist-tag** on, the environment name `promote`, the file name `promote.yml`.

   `release.yml` has the same gap that step 7 closes for `promote.yml`: its trusted publisher names no environment. That is tracked in the issue log and isn't changed here.

## Troubleshooting

- **`ENEEDAUTH` or 404 on publish:** check that the trusted publisher names `release.yml` (renaming the workflow breaks it), that `repository.url` in the package's `package.json` is `git+https://github.com/nikovirtala/ark.git`, that the configuration hasn't expired and that "Allow npm publish" is checked.
- If the settings are right and pnpm's native publish still fails the OIDC exchange, set `script: pnpm exec changeset publish --tag next` on the publish step in `release.yml`. Keep `--tag next`: with `script`, the action ignores the pack folder and the CLI makes its own plan, so the guard, which reads the pack folder, doesn't cover that path, and without the tag the packages go to `latest`.
- **`promote.yml` refuses:** each line that starts with `REFUSED` names the check and what to do. Nothing moved. The `ring-runs-next` check reads kiro-remote's `.mcp.json` and `.kiro/settings/mcp.json` from its default branch, so a change there counts only once it is merged.
- **The `move` job fails at `npm dist-tag add`:** check that the configuration for `promote.yml` exists on that package, names `nikovirtala/ark`, `promote.yml` and the environment `promote` exactly, hasn't expired and has **Allow npm dist-tag** checked. The job needs npm 11.21.0 or later, which the workflow installs at an exact version, and `id-token: write`, which only its `move` job has.
