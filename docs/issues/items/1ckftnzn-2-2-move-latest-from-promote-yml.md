# ark-package/2.2 Move latest from promote.yml

## Goal
A workflow that a person starts moves `latest` to a version that is on `next`, or back to an earlier one, and can't publish.

## Notes
docs/design/ark-move.md, "Version and release". ARK-43, ARK-44, ADR-0029, ADR-0031. Touches `.github/workflows/promote.yml` (new), its script and test, `factory.toml` (new), `RELEASING.md`.

- Inputs: package, version, and promote or move back. Promote refuses a version that isn't on `next`. Moving back refuses one that was never published, and the 0.0.0 placeholder.
- npm's docs of December 2026: a package can have up to ten trusted publishers, "Allow npm dist-tag" is a permission of its own, and `npm dist-tag` over OIDC needs npm 11.21.0 or later. Pin the npm that the job uses.
- ADR-0030 and ADR-0031 keep the ring's name and the seven days between reading and writing in the factory configuration, `factory.toml`, which was never built. Add that file with those two values and nothing else.
- For a package with a ring, promoting asks for one line on how the ring used the version, and prints it with the open issues in ark that name the version. It also refuses while the ring's committed MCP configs don't run the package's `@next` (ARK-44). ADR-0031 asks for no reproducible report, and not for a number of calls, so silence is shown and not judged.
- The checks that need ark's server (three clean runs, mixed versions) are 6.1 and plug in here.
- Add the new workflow to ADR-0029's scope with `adr scope`, as that decision asks.
- `RELEASING.md` gets the owner's steps for the second trusted publisher, with what each page shows.

## Done when
- Tests against a registry on this machine: promote, move back, and each refusal, the ring that doesn't run `@next` among them
- The workflow has no publish step, and a test fails when one of its jobs could run `npm publish` or `changeset publish`
- `RELEASING.md` has every step for setting it up and for running it, both ways
