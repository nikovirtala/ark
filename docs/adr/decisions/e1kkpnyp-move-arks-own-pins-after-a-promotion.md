# Move ark's own pins after a promotion

## Context
ADR-0017 runs ark's own agent tooling from the previous release, at exact pins, and has the release workflow open the pull request that bumps them as soon as a release publishes. When it was written, publishing a version also moved `latest` to it.

ADR-0029, accepted and not built yet, splits that moment in two: a release is published to `next`, and a version reaches `latest` only when it is promoted. A pull request opened at publish would offer ark's own agents a version that nobody has promoted, and nothing in it would say so. If that version is bad, merging it can break the tools needed to fix it.

ADR-0031 already gives one repository, the ring, the job of running `next` in real use before a promotion.

## Decision
We will move ark's own pins after a promotion, not after a publish.

- **The pins follow `latest`.** For ark's own agent tooling, the previous release is the promoted one. Its pins are only ever moved to the exact version that `latest` names, never to one that is only on `next`.
- **A promotion opens the pull request.** When `latest` moves for a tool that ark pins, a pull request sets every pin to what `latest` names at that time. It is reviewed like any other change, and merging it is when ark starts using the version. A publish opens no such pull request.
- **There is at most one.** A later promotion updates the open pull request. The same holds when `latest` moves back to an earlier version: the pull request offers that one, or is closed when ark's pins already match.
- **The pinned version writes the setup.** The pull request reruns the setup with the `init` of the version that it pins, not with the workspace build, because `main` may have moved on since that version was published.
- **Moving the tag stays separate.** The job that moves `latest` gains no permission to write to the repository. Another job opens the pull request, and if it fails, the promotion stands.

The rest of ADR-0017 stays as it is: exact pins, a pull request and never a push to `main`, and CI that proves the workspace build on ark's own logs.

## Scope
When the pull request that bumps ark's own pins opens, for which version, and what writes the setup in it. That is the `self-update` job in `.github/workflows/release.yml` today, and moves to the promotion workflow of ADR-0029. It takes effect when ark's own repository moves to `@nikovirtala/ark`. Until then, a pull request for an adr or issues version that isn't promoted is not merged.

It refines ADR-0017. It changes nothing about the ring (ADR-0031) or about what other repositories run (ADR-0029).

## Consequences
Easier: a bad release that is stopped at `next` never reaches ark's own agents, so the tools for fixing it keep working. Once this is built, nobody has to remember to hold back a pull request until a promotion.

Harder: ark starts to use a version later than today, by the time between publish and promotion. A fault that only ark's own repository would show is still found after `latest` has moved, as it is today. CI's run of the workspace build on ark's own logs covers part of that.

Risk: a promotion whose pull request fails to open leaves ark on an older version. The failed job shows it, and so do ark's own servers once they compare themselves with `latest` (ADR-0029).
