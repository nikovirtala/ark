# Design document: Moving to one ark package

A mini design. It belongs to [One ark package](ark-package.md), which says what is built; this one says how it is released and how repositories that use adr and issues get there. Requirement ids are shared by the two.

## Context and scope

adr and issues become one package, `@nikovirtala/ark`. Several repositories use them today, each with its own mix of MCP entries, harness hook scripts, git hooks, merge drivers and skill copies; draft and kiro-remote also have them as dependencies. A new package that nobody moves to is a third tool, and a move that is missed in one place leaves two versions writing to one log.

This design covers the package's version, its first release, what `ark init` changes in a repository and in a clone, and when the old packages end. Nothing under a repository's logs changes.

## Goals and non-goals

**Goals**

- One command moves a repository, and running it again changes nothing.
- A clone that nobody touched moves by itself, or goes on working until it does.
- A bad first release reaches the ring repository and no other.

**Non-goals**

- **Editing `package.json`.** `ark init` names the swap. Which package manager, and what else holds the old name, is the repository's.
- **A shim release of the old packages** that points to the new one. Their published versions keep working for whoever pins them.
- **Moving personal settings.** They are outside the repository, and `ark init` only says where to look.

## Detailed design

### Version and release

`@nikovirtala/ark` has one version, starting at 0.1.0 as a new package, and a release publishes it when any kind changes. ADR-0001's reason for independent versions, not publishing unchanged packages, matters less with one package: what a consumer needs to know is whether a version reads its log, and that's the envelope and schema versions in every event, kept compatible by ADR-0030. Changesets entries name the kind they change, so the changelog still says what moved.

**The channels come first.** ADR-0029 (publish to `next`, promote to `latest`) and ADR-0031 (one ring repository runs `next`) are accepted, but not built. On 28 December 2026 `release.yml` publishes straight to `latest`, there is no `promote.yml`, npm has no `next` tag for adr, issues or ledger, `init` pins exact versions, and kiro-remote, the ring, pins 0.12.0. With one package a bad release reaches every kind, and the channels are the main thing that stops it, so building them is a precondition of ark's first release, not part of this design:

- `release.yml` publishes to `next`, and only there;
- `promote.yml` moves `latest` forward once ADR-0029's promotion checks pass, and back, with a trusted publisher that isn't given the right to publish (npm lets every new trusted publisher stage a package, which a maintainer then has to approve, so it can't publish by itself);
- `init` writes `@latest` MCP entries in repositories other than ark;
- a server compares its version with `latest` when it starts, and says so when it's behind.

0.1.0 then goes to `next`, and the ring moves over first, its entry set to `@nikovirtala/ark@next` by hand, so that ADR-0031's condition, no reproducible report from the ring, says something about ark. As ADR-0031 decided, promotion doesn't wait for a number of calls. Promotion to `latest` follows, and only after it are the old packages deprecated on npm, with a message naming `@nikovirtala/ark`, and the other repositories moved. The 0.0.0 placeholder that npm needs before a trusted publisher can be set up ([RELEASING.md](../../RELEASING.md)) holds `latest` until then, so `@latest` can't resolve to an unpromoted ark. The old packages' published versions keep working for the repositories pinned to them, and no shim release follows. ark's own tooling keeps running the previous release with exact pins (ADR-0017).

**What 0.1.0 holds.** One package, one server, the shared reads and links, the aliases, `ark init`, and reading links to plans. The write commands and tools keep names and inputs, so nobody sees whether they are generated. So 0.1.0 may still register them by hand, and generating them (ARK-4 and ARK-5) follows in a later release, before the plan kind, which is the first to be written that way. Everything else in the two designs holds from 0.1.0.

*Trade-off:* for a while the package has the shape people see and not yet the one that makes the next kind cheap. In return the riskiest part doesn't hold up the move, and plans can be written a week after 0.1.0 reaches `latest`.

### Moving a repository over

`ark init` does in one run what `adr init --setup` and `issues init --setup` do today, for every kind the repository has, and takes the flags they take with `--setup`. It makes one commit, `chore: set up ark` unless `-m` says otherwise, when every log has `auto_commit` on, and only stages otherwise. `[setup]` tables that differ between the logs' configs are an error naming the key, because there is one setup.

- **MCP entries.** It writes one entry, `ark`, in place of `adr` and `issues`, for each harness it sets up, and removes the pieces it replaces from `ark-setup.lock` (`claude.mcp.adr`, `claude.mcp.issues` and their Kiro counterparts). This is new: today init retires only SKILL.md copies.
- **Rules that name the server.** Claude Code and Kiro name an MCP tool by its server (`mcp__adr__adr_propose`, `@adr/adr_propose`), so the names change with the server entry, and a permission rule written for the old name stops matching. An allow rule then only asks again, but a deny rule stops denying. ark's own setup writes no such rule, and neither draft nor kiro-remote has one committed. `ark init` and `ark doctor` name each one they find in the harness settings they already read. Personal settings are outside the repository, so the note says to look there too.
- **Harness hook scripts.** It rewrites `session-start.sh` and `before-edit.sh`, which today run the pinned `@nikovirtala/adr` and `@nikovirtala/issues`, and Kiro's `protect-logs.sh`, which links their READMEs. The first two run `@nikovirtala/ark` at the exact version that wrote them, and session start calls `ark hooks install` once. *Trade-off:* an MCP entry follows `latest`, but these scripts, the git hooks and the merge drivers stay at that version until `ark init` runs again, so no edit waits on the registry. ADR-0030 keeps an older release reading the logs only until a new event form is written, so a pin can't lag forever: `doctor` reports one older than the ark that runs it as a gap naming `ark init`, without failing, as it does for a wrong version today. Left alone, session start would run `adr hooks install` and put the old registrations back.
- **Git hooks and merge drivers.** `ark hooks install` registers one tool, `ark`, in the hook shims (ADR-0011) and removes the `adr` and `issues` registrations; other tools' stay. It also rewrites the clone's merge drivers. They keep the names `adr-index` and `issues-index`, which `.gitattributes` uses, but run `ark adr index --merge` and `ark issues index --merge`, with `@nikovirtala/ark` as the package npx falls back to. Today's lookup tries `node_modules/.bin`, the PATH, then npx. For `ark` it skips the PATH, because other programs have that name (npm's unscoped `ark` installs one).
- **Skill files.** For harnesses that still read them (Kiro, per ADR-0033), it writes the `ark`, `adr` and `issues` skills and replaces the old copies that the hash lists in `skill-history.ts` recognise. The 0.12.0 skills hash to the values already listed, so no hash is added. A hand-edited copy is left alone and `doctor` reports it.
- **Pointers and attributes.** It rewrites the AGENTS.md pointer lines it owns to name ark's skills, and keeps `gitattributes.adr` and `gitattributes.issues`, which are per log.

A piece someone edited is kept, with a note naming the `--force` that replaces it, as init does today. Nothing under the logs is written, and a log without a config file stays without one.

**Each clone moves by itself.** Hooks and merge drivers live in `.git`, so `ark init` moves only the clone it runs in. Another clone moves at its next session start, or with `ark doctor --fix-clone`. Until then its hooks run the old release, which reads what ark's first version writes, since no event changes. A session on a branch from before the move registers adr and issues again, so the checks run twice until the next `ark hooks install`.

**Repositories that install the tools as packages.** `ark init` doesn't edit `package.json`, so where adr and issues are dev dependencies, as in draft and kiro-remote, everything that calls `node_modules/.bin/adr` or `pnpm exec adr` goes on running the old release. In draft that is its own `.githooks/ark.sh` and its CI. Replacing the two dependencies with `@nikovirtala/ark` moves these callers without editing a script, because the package brings the `adr` and `issues` commands. `ark init` and `ark doctor` name the swap for as long as an old dependency is there. An `adr` or `issues` installed globally, which draft's desktop app finds on the PATH, is replaced by hand on each machine.

ark's own repository moves last, once ark's first release is promoted, because its tooling runs the previous release (ADR-0017). Its move also edits `[setup.pins]` in its two configs, which name adr and issues today. Between the merge of the packages and that move, the workspace has only `ark`, while the committed setup is still what adr and issues 0.12.0 wrote. So in that window CI checks the committed setup (R9) with the pinned releases' `init`, not the workspace's, and the release workflow's `self-update` job opens no pull request, because it finds no new adr or issues version. From ark's own move on, the pull request that bumps its pins opens after a promotion to `latest`, not after a publish (e1kkpnyp).

### Worked examples

**draft moves over.** draft has adr and issues 0.10.0 as dev dependencies, and its Claude Code and Kiro MCP configs have two entries each, such as `npx -y @nikovirtala/adr@0.10.0 mcp`. Its adr log has the default `mcp_can_decide = false`. Its git hooks are its own: `.githooks/ark.sh` calls `node_modules/.bin/adr` and `node_modules/.bin/issues`. ark 0.1.0 is on `latest`, and someone runs `npx @nikovirtala/ark@latest init`.

Expected, after `init`:

- Each MCP config has one entry, `ark`, running `npx -y --prefer-online @nikovirtala/ark@latest mcp` with the same `ARK_AGENT` and `ARK_ON_BEHALF_OF`. The server lists 22 tools and serves three skills.
- `ark-setup.lock` loses `claude.mcp.adr`, `claude.mcp.issues`, `kiro.mcp.adr` and `kiro.mcp.issues` and gains `claude.mcp.ark` and `kiro.mcp.ark`. The hashes of the five hook scripts change (`claude.hook.session-start`, `claude.hook.before-edit`, and Kiro's `session-start`, `before-edit` and `protect-logs`). `claude.settings`, Kiro's three hook definitions and the two `gitattributes` pieces stay as they are.
- `.claude/skills/adr` and `.claude/skills/issues` are gone, `.kiro/skills` has `ark`, `adr` and `issues`, and the two AGENTS.md pointer lines name what exists.
- Both logs have `auto_commit` on, so there is one commit. It holds no file under `docs/adr/` or `docs/issues/`, and not `package.json`. init and `ark doctor` name the two old dependencies and the swap. Until the swap, `pnpm exec adr --version` prints 0.10.0, and the git hooks and CI run that release.

After `pnpm remove @nikovirtala/adr @nikovirtala/issues` and `pnpm add -DE @nikovirtala/ark@0.1.0` (with an entry in `minimumReleaseAgeExclude`, as draft has for adr and issues, if the release is younger than pnpm's minimum age), `pnpm exec adr --version` prints 0.1.0. `.githooks/ark.sh` and the CI steps `adr verify` and `issues verify` are unedited and each check their own log. `adr list` prints what 0.12.0 printed.

**A clone that has the old hooks.** A clone of a repository with both logs and committed indexes has `adr@0.12.0`, `issues@0.12.0` and `commitlint` registered in its hook shims, and the merge drivers `adr-index` and `issues-index`. It pulls the move and starts a session.

Expected: the shims register `ark@0.1.0` and `commitlint`. `git config merge.adr-index.driver` runs `ark adr index --merge` and falls back to `@nikovirtala/ark@0.1.0`, and `issues-index` does the same for issues. Starting a second session changes nothing.

## Requirements

- **ARK-21** ledger MUST NOT be published from this repository once ark's first version is released.
- **ARK-22** `ark init` MUST replace the adr and issues MCP server entries it owns with one `ark` entry and remove their pieces from `ark-setup.lock`.
- **ARK-23** `ark init` MUST NOT change a skill file that its kind's hash list doesn't recognise, unless `--force` names it.
- **ARK-24** `ark init` and `ark doctor` MUST report a repository that still depends on `@nikovirtala/adr` or `@nikovirtala/issues`, naming the swap to `@nikovirtala/ark`.
- **ARK-26** A Changesets entry for ark SHOULD name the kinds it changes.
- **ARK-28** `@nikovirtala/adr`, `@nikovirtala/issues` and `@nikovirtala/ledger` MUST be deprecated on npm, naming `@nikovirtala/ark`, once ark's first version is on `latest`.
- **ARK-40** `ark init` MUST rewrite the harness hook scripts it owns so that they run no command of `@nikovirtala/adr` or `@nikovirtala/issues`.
- **ARK-41** `ark hooks install` MUST remove the `adr` and `issues` registrations from the clone's hook shims and leave other tools' registrations in place.
- **ARK-42** `ark hooks install` MUST point the clone's `adr-index` and `issues-index` merge drivers at `@nikovirtala/ark`.
- **ARK-43** ark's first version MUST NOT be published before ADR-0029 is built: publishing to `next`, promotion after its checks and back, `@latest` entries from `init`, and the version check at server start.
- **ARK-44** ark's first version MUST NOT be promoted to `latest` before the ring repository's MCP configuration runs `@nikovirtala/ark@next` (ADR-0031).
- **ARK-45** The git hooks and merge drivers MUST NOT run an `ark` found on the PATH.
- **ARK-50** `ark init` and `ark doctor` MUST name every permission rule in the harness settings they read that names the `adr` or `issues` MCP server.

## Alternatives considered

**Do nothing about the move: release ark and let each repository change when it wants.** No code in `init`. But the old MCP entries, hook scripts and merge drivers are files that `init` wrote, and someone would have to find all of them by hand in every repository, and in every clone.

**Release before the channels exist.** Publish 0.1.0 to `latest` and pin exact versions everywhere, as adr and issues do today. Nothing waits, and exact pins hold a bad release back. Rejected: every fix then needs a bump pull request in each repository, which ADR-0029 set out to end, and each repository's setup is rewritten a second time when the channels come.

**Shims:** a last release of adr and issues that runs ark. Every pinned repository would move with one version bump. Rejected: the MCP entries would still start two servers, each listing the shared tools, and the shims would have to be released for as long as anyone pins them.

## Cross-cutting concerns

**Security.** Permission rules that name the old servers stop matching, and a deny rule that stops matching no longer denies. That is why `ark init` and `ark doctor` name each one they find (ARK-50).

**Bin collisions.** While both `@nikovirtala/adr` and `@nikovirtala/ark` are installed, two packages provide `adr` and `issues`; `init`, `doctor` and the deprecation message say to swap the old ones out.
