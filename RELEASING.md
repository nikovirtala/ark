# Releasing

Packages are versioned independently with [Changesets](https://github.com/changesets/changesets) and published to npm from GitHub Actions ([release.yml](.github/workflows/release.yml)) with npm trusted publishing and provenance. No `NPM_TOKEN` secret is used.

## Channels

A release goes through two npm dist-tags (ADR-0029):

- **`next`** is where a release lands. [release.yml](.github/workflows/release.yml) publishes every package to `next`, and only there. Someone who wants a release before it is promoted installs `@nikovirtala/<package>@next`.
- **`latest`** is what `npm install` and `@latest` resolve, and it stays on the version it has until somebody moves it on purpose.

The publish plan carries the tag, and the pinned Changesets actions have no input for one. So the pack job writes the plan with [scripts/release-next.mjs](scripts/release-next.mjs) (`plan`), and the publish job runs `release-next.mjs guard` on the pack folder right before it publishes. The guard stops the job unless every entry in the plan is for `next`. An empty plan passes, and the run stays green with nothing published. ADR-0029's `promote.yml` doesn't exist yet (task 2.2), so a person moves `latest` by hand.

## Flow

1. With a change that should be released, run `pnpm changeset`, pick the packages and bump types, and commit the generated file.
2. When that reaches `main`, the release workflow opens or updates the **"chore: version packages"** PR, which bumps versions, writes changelogs and deletes the consumed changesets.
3. Merging the version PR publishes the bumped public packages to npm under the dist-tag `next`, with provenance, and creates their git tags and GitHub releases. `latest` doesn't move. A package that npm doesn't have yet goes to `next` as well.
4. Moving `latest` is a separate step. Until `promote.yml` exists, a person signed in to npm with an account that can publish the package does it from any shell:

   ```sh
   npm dist-tag ls @nikovirtala/<package>                      # next is the new version, latest the old one
   npm dist-tag add @nikovirtala/<package>@<version> latest    # promote
   npm dist-tag add @nikovirtala/<package>@<previous> latest   # roll back
   ```

   npm asks for a one-time password when the account has two-factor authentication. The release workflow never moves `latest`.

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

## Troubleshooting

- **`ENEEDAUTH` or 404 on publish:** check that the trusted publisher names `release.yml` (renaming the workflow breaks it), that `repository.url` in the package's `package.json` is `git+https://github.com/nikovirtala/ark.git`, that the configuration hasn't expired and that "Allow npm publish" is checked.
- If the settings are right and pnpm's native publish still fails the OIDC exchange, set `script: pnpm exec changeset publish --tag next` on the publish step in `release.yml`. Keep `--tag next`: with `script`, the action ignores the pack folder and the CLI makes its own plan, so the guard, which reads the pack folder, doesn't cover that path, and without the tag the packages go to `latest`.
