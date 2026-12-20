# Design document: One ark package whose kinds declare their verbs

Dec 20, 2026 · revised Dec 22, 2026 after a review · replaces the packaging, versioning and surface parts of [ark v1](../00-ark-v1.md); its ledger model, envelope and shared conventions still hold

## Context and scope

ark ships each kind as its own npm package with its own CLI and MCP server: `@nikovirtala/adr` 0.12.0 and `@nikovirtala/issues` 0.12.0, both on `@nikovirtala/ledger` 0.21.0. `@nikovirtala/deployment` 0.1.0 lives in the same repository and doesn't use ledger. [ark v1](../00-ark-v1.md) lists "a single combined CLI" as a non-goal, and ADR-0001 decided one package per tool, each released on its own.

Two things have changed since then.

- **The two tools have grown the same surface twice.** adr and issues hand-write every CLI command and MCP tool, and a set of modules exists in both with partly the same code: in `search`, about 93 of 178 lines are identical. With every policy on, the two servers list 32 tools (adr 15, issues 17). Ten of them are the same five reads, named twice: `get`, `list`, `search`, `for_path` and `templates`.
- **The loop needs the records together.** The [loop design](https://github.com/nikovirtala/ark/pull/159), still a draft, asks that one install give a project the whole loop, and that records of different kinds link to each other and are read the same way. With one package per kind, a link between two kinds has to live in one of them, and nothing reads across kinds.

More kinds have been proposed (prompt in [#151](https://github.com/nikovirtala/ark/pull/151), review, lessons), but the loop design adds kinds only once use shows they're needed. This design doesn't depend on them; it makes each one cheaper if it comes.

This design covers the package, its CLI and MCP surfaces, how a kind declares them, policies, versioning, skills, the two ways the server is delivered (the npm package, and a hosted remote server), and how repositories already using adr and issues move over. It does not change ledger's model, the event envelope or any kind's events.

**Decisions.** Proposed in this change, for acceptance: hdfh4bjh (one package, ledger bundled; supersedes ADR-0001 and ADR-0002), th6xp188 (kinds declare their verbs, shared reads; says where ADR-0013's and ADR-0014's policies live, and refines ADR-0012 for the shared reads and ADR-0015 for bare numbers) and xg56zcmw (kinds stay apart from CLI and MCP code inside the package; supersedes ADR-0006).

Sources: [ark v1](../00-ark-v1.md), [agent setup](../03-setup-v1.md), [deployment](../04-deployment-v1.md) and the ADRs cited below; the code at `e4fd27e`; the agent setup, git hooks and CI of [kiro-remote](https://github.com/nikovirtala/kiro-remote) and [draft](https://github.com/nikovirtala/draft), and the packages on npm, on 22 December 2026; the discussions of 11 and 15 December 2026.

## Why a design doc

Merging two packages is mechanical; what isn't is which verbs belong to a kind and which to every kind, how much of a surface and its policy can be declared, what replaces independent versions, how a hosted server stays the same server, and how repositories move without their logs changing.

It runs over the ten pages a design aims for because the move is part of it: the aliases, the kept tool names and the deprecations exist for the move, and can't be judged without it.

## Goals and non-goals

**Goal:** adding a kind means writing its domain, not another tool.

That holds when:

- a project installs one package and configures one MCP server, whatever kinds it uses;
- a host can serve the same server over HTTP, so someone with no checkout (a chat client, a phone) can later reach ark by URL;
- a new kind adds its own verbs, and at most a filter to the shared reads, but no other command or tool;
- reading and linking work the same for every kind, including one an agent has never seen;
- a repository using adr and issues today moves with `ark init`, plus one dependency swap where it installs them as packages, and no file under its logs changes;
- the write commands and tools people and agents use today keep their names (`adr new`, `adr accept 12`, `issues close 42`, `adr_propose`, `issues_open`), except the three link tools, which become `ark_link` and `ark_unlink`; every policy that decides what an agent may do holds as it does.

**Non-goals**

- **Generic verbs for writing.** `ark apply` or `ark event <id> accept` would keep the tool list fixed, but the domain's words (`accept`, `close`) say what an event means (see Alternatives).
- **Folding deployment, artifact or release in.** deployment drives AWS and is used as a library by kiro-remote's pipeline. artifact is a server with its own storage. release doesn't exist yet. Each stays its own package.
- **Holding kinds that live in other projects.** kiro-remote's and draft's records stay where they're decided (ADR-0025), so neither depends on ark.
- **Third-party kinds.** Kinds are declared inside ark's repository (ADR-0002, restated by hdfh4bjh).
- **Running the hosted server.** Hosting, sign-in, the branch a session works on, attribution from a token and repository access are a design of their own. This design makes the package's server mountable and lists what that design must settle.
- **Serving the whole loop's skills now.** ark serves the skills of the kinds it knows. Serving the tools for every step of the loop is the direction (see [Skills](#skills)), not part of this design.
- **wiki and context as kinds.** The shared reads do context's job; wiki waits for its own design.

## Overview

ark becomes one npm package, `@nikovirtala/ark`, with an `ark` binary and one MCP server, `ark mcp`. ledger stays a separate workspace package in the repository, but private: it's bundled into ark and no longer published.

Every record command has one of two shapes:

- **Kind verbs write.** Each kind declares its verbs next to its event types, in its own words: the name on each surface (adr's propose is `adr new` on the CLI and `adr_propose` over MCP, as today), the input, the policies that decide whether an agent sees and may run it, and a handler when one event isn't the whole verb. The CLI command and the MCP tool are generated from the declaration. A verb can exist on one surface only: `issues reopen` has no tool, as ADR-0014 decided. A kind may also declare a read of its own, like `issues ready`.
- **Shared verbs read and relate.** `ark show`, `ark list`, `ark search`, `ark for`, `ark templates`, `ark link` and `ark unlink` take a record of any kind and return the same header with the kind's own document inside. They're the contract for whoever doesn't care which kind a record is: context, an artifact index, an agent following links.

Suite commands (`init`, `verify`, `doctor`, `hooks`, `index`, `sources`, `mcp`) run once for every kind the repository has. A repository has a kind when it has the kind's config file, or at least one event under the kind's default root (`docs/adr`, `docs/issues`).

The server is delivered two ways: from the npm package over stdio, next to a checkout, or hosted and reached by URL over Streamable HTTP. This design builds the first and makes the second a host for the same server; running it is a later design.

`adr` and `issues` stay as aliases of `ark adr` and `ark issues`. Logs, config files and events are read as they are. The package has one version; compatibility is carried by the envelope and schema versions in every event (ADR-0030), as it always was.

**The weakest part is the declaration.** Several of the 18 write tools aren't one event: `supersede` touches two subjects, and `accept` and `close` have checks of their own. If most verbs need handlers, generation saves only their registration. Moving adr's verbs first shows it: if more than half need handlers, the declaration shrinks to names, input, policies and description, and the gain is mostly the shared reads and the one server.

## Detailed design

### Package and repository

```
packages/
  ark/          # @nikovirtala/ark: bins ark, adr, issues; the kinds under src/kinds/
  ledger/       # private: true, bundled into ark
  deployment/   # @nikovirtala/deployment, unchanged
```

adr and issues move into `packages/ark/src/kinds/adr` and `src/kinds/issues`, each with a kind module and a surface module. ledger keeps its own workspace package, so its layer test stays as it is. ADR-0006's boundary stays inside the package: a kind module imports only ledger's root entry and other kind modules, never CLI or MCP code, and a test fails the build if it does. What goes is the public `@nikovirtala/<tool>/kind` subpath. ark exports only its binaries and `./package.json` until someone outside ark needs a library entry. On 20 December 2026 nothing outside ark imports ledger or a kind: kiro-remote and draft use the CLIs and servers only, and draft keeps its own context log (its ADR q7hkbw4h), with ark's ledger noted as an option.

*Trade-off:* a project wanting only adr installs every kind.

### Verbs

Every command and tool that exists today maps to a verb:

| Kind | Verb | CLI today | MCP today | Shape |
| --- | --- | --- | --- | --- |
| adr | propose | `new` | `adr_propose` | kind |
| adr | update-draft | (edit the file) | `adr_update_draft` | kind, MCP only |
| adr | accept, reject, deprecate, supersede | same | `adr_<verb>`, only with `mcp_can_decide` | kind |
| adr | withdraw, note, scope | same | `adr_<verb>` | kind |
| issues | open | `new` | `issues_open` | kind |
| issues | update | `edit` | `issues_update` | kind |
| issues | comment, start, stop, label, assign, scope | same | `issues_<verb>` | kind |
| issues | close | same | `issues_close`, only with `mcp_can_close` | kind |
| issues | reopen | same | none (ADR-0014) | kind, CLI only |
| issues | work | same | none | kind, CLI only, worktree state |
| issues | ready | same | `issues_ready` | kind read |
| both | show | `show` | `adr_get`, `issues_get` | shared |
| both | list, search | same | `<kind>_<verb>` | shared |
| both | link | `link` | `adr_link`, `issues_link` | shared, `ark_link` |
| issues | unlink | `unlink` | `issues_unlink` | shared, `ark_unlink` |
| both | for | `for` | `<kind>_for_path` | shared |
| both | templates | (none) | `<kind>_templates` | shared |

A kind declares each of its verbs:

```ts
verbs: {
  propose: {
    writes: "proposed",
    names: { cli: "new", mcp: "propose" },   // ark adr new, adr_propose
    input: { title: text, template: optional(name), supersedes: list(subjectRef) },
    policies: { listed: "always", call: [] },
    describe: "Propose a decision from a template",
    handle: "propose",                        // a named handler, when one event isn't the verb
  },
  reopen: {                                   // in issues
    writes: "reopened",
    names: { cli: "reopen", mcp: null },      // no tool: ADR-0014
    unavailable: "reopen-is-human",           // the reason the server gives an agent that asks
    // …
  },
}
```

From that, ark builds the CLI command, the MCP tool and its input schema. A verb with no handler appends its one event through ledger's write path, the same `apply` and write driver adr and issues share today.

### Policies

A verb is governed in three places, and the declaration only names what applies; it never holds the code:

- **Log rules** stay in the kind and run on every write, from any surface: `accept_requires_human`, issues' close policy (`mcp_can_close` and `close_requires_human`), legal transitions, invariants. `verify` checks them again in CI.
- **Listing** decides at server start whether an agent sees the tool. `listed` names a condition: `always`, `mcp_can_decide` (adr's four decision tools, ADR-0013) or `mcp_can_close` (`issues_close`). `mcp_can_close` works in both places, because ADR-0014 made it a rule of the log: with it off, the CLI refuses an agent's close too. An agent that calls a tool that isn't listed, or one with no tool such as `issues_reopen`, gets the usage error with the reason the declaration names, as the servers' unavailable reasons do today.
- **Call checks** run in the MCP server before a listed tool writes: the own-proposal rule (an agent edits, scopes or withdraws only proposals made for the person it acts for, ADR-0013) and the scope check on accepted decisions.

The functions behind the names live in each kind's surface module, looked up by name, so kind modules stay free of MCP code (ADR-0006) and MCP policy stays in the server (ADR-0013).

### Shared verbs

**Inputs and defaults.** The shared reads take the inputs today's read tools have, one name each:

| Input (MCP, CLI) | Verbs | Default |
| --- | --- | --- |
| `kind`, `--kind` | all reads | every kind the repository has |
| `state`, `--state` | list, search | the kind's active states: `proposed` and `accepted`; `open` and `in-progress` |
| `include_inactive`, `--all` | list, search (`--all` on `for` too) | off; an error together with `state` |
| a kind's own filters: for issues `label`, `--label` and `assignee`, `--assignee` (`me` is the person acted for) | list, search | none |
| `limit`, `--limit` | list, search | list: no limit; search: 10 |
| `source`, `--source` | list, search | the repository's own logs |
| `ref`, `include_history`, `include_comments` | show (on the CLI `--history`, `--no-comments` and `--commits`; `--ref` on every read) | the working tree, off, on |

`show` takes one ref, `search` a query and `for` paths. `for` keeps each kind's rule for what governs a path: a superseded decision is returned with its warning, and a closed issue only with `--all`, on the CLI only, as `issues for --all` does today. `--since` stays on the CLI only, for the hooks. It lists every state unless `--state` is given, as today, since closed issues and superseded decisions are what it's there to show. What counts as a change stays each kind's rule: for issues, one closed, reopened or assigned to you.

`list` groups records by kind, adr first, each in its kind's own order. `search` ranks all kinds together by score, which adr and issues already compute the same way, and breaks ties in `list`'s order of kinds, then as each kind does today. `limit` counts the records of all kinds. `source` reads the kinds whose config has a `[[sources]]` entry of that name, and is a usage error when none has; `ark sources fetch <name>` follows the same rule.

States are OR-ed, and every other filter is AND-ed, as in `issues list` today. A record whose kind doesn't declare a given filter doesn't match, so `label` alone narrows a list to issues. A state that no chosen kind has is a usage error.

One default changes: `adr_list` returns decisions in every status, `ark_list` only the active ones, and it says how many inactive matches each log left out. The aliases keep their own defaults and flags, so `adr list` still lists every status.

**A kind may declare filters:** a name, a type and the field it matches, next to its verbs. Each becomes an optional input of `ark_list` and `ark_search`, so a new kind can add an input to those two tools, never a tool. A test fails when two kinds give one name different types. *Trade-off:* the two schemas grow with the kinds; keeping `issues_list` beside `ark_list` would instead bring back a list tool per kind.

**Results.** `show`, `list`, `search` and `for` return `ark-record/v1`. It has `logs`, one entry per log read (root, ref, commit, numbering, findings, counts, and with `--since` the events that changed), and `records`, each a header (`kind`, `id`, `display`, `title`, `state`, `scope`, `links`, `warning`) with what the kind's own command returns for that record, unchanged, under `data`:

| Verb | `data` | Beside it |
| --- | --- | --- |
| show | the `adr-show/v1` or `issues-show/v1` document | |
| list | the record's entry in `adr-list/v1` or `issues-list/v1` | |
| search | the decision or issue in the search result | `match`: score, matched fields, excerpt |
| for | the record's entry for a path in `adr-for/v1` or `issues-for/v1` | `match`: the path and what matched it; `paths` lists every path asked for, with or without records |

A template isn't a record, so `templates` returns `ark-templates/v1`: each kind's current templates document, under the kind's name. In both formats `kind` is the word people type, `adr` or `issues`.

MCP results carry the document the CLI prints under `--json`, as ADR-0012 requires. Kind verbs and the kind aliases return their current documents unchanged, so `adr show --json` and `issues list --json` keep the format ADR-0012 fixed. *Trade-off:* the header repeats part of `data`: the 92 active records in ark's own logs on 22 December 2026 take about 93 KB this way, and 70 KB without headers.

**Refs** are what people write: `ADR-0031`, `?42` or an 8-character id. A qualified id (ADR-0005) names only the target of a link, as today, and is looked up in the starting kind's config. Through a kind, a bare number means that kind's number, as today. In a shared verb, one that matches two kinds is a usage error (exit 2) listing both; `ADR-12` or `?12` chooses, and on a read so does `--kind`. That takes away the advice ADR-0015 gives for a shell, to type the bare number because `?` is a glob: in zsh, macOS's default shell, an unquoted `?12` fails before ark runs. So wherever the CLI tells a person to write an issue number, it quotes it, `'?12'`, and names the form that needs no quotes, `ark issues show 12`. In `link` and `unlink` the relation narrows the target first: with `implements`, a bare `12` is ADR-0012, as today.

**Links** stay events in the log of the record they start from. Each kind declares the relations it may start and their target kinds: adr `relates-to`, `refines` and `depends-on` toward decisions; issues `depends-on`, `part-of` and `relates-to` toward issues and `implements` toward decisions. `ark link` checks the declaration and routes to the kind; `show` derives the other side. `ark_link` and `ark_unlink` take `id`, `to` and `rel`, as today's three link tools do, and return the starting kind's write document. adr has no event that removes a link, so `ark unlink` refuses a decision, and a server for a repository with only adr doesn't list `ark_unlink`. The relation layer stays in the kinds until a third kind needs one (ark v1, step 5).

### Suite commands

A command that works on a log is limited by the kind it's called through. One that works on the repository's setup is the same whichever name starts it, because there is one setup.

| Command | `ark …` | `adr …`, `issues …` (`ark adr …`, `ark issues …`) |
| --- | --- | --- |
| `verify`, `index`, `sources` | every log | that log only, as today |
| `hooks run pre-commit`, `hooks trailers` | every log | that log only, as today |
| `index --merge` | a usage error: git merges one file | that log's `index.md`, as today |
| `hooks install`, `uninstall`, `print`; `doctor` | the one `ark` registration and setup | the same, with a note |
| `init` | writes the setup for every kind the repository has; with none, exits 2 and names `ark adr init` and `ark issues init` | starts that log (config and templates), as today; `--setup` adds what `ark init` does |
| `mcp` | the one server; with no kind in the repository, exits 2 like `init` | exits 2 and names `ark mcp` |

`ark verify` applies each log's own `fail_on` and exits 1 if any log fails. CI that runs `adr verify` and then `issues verify` checks what it checked before. `adr mcp` refuses because a second server would list the shared tools twice. `--root` names one log, so it needs a kind. A log that only `--root` finds today needs a config at the repository's root naming it (`[log] root`) before the suite commands and the server see it.

### The MCP server

`ark mcp` serves the kinds the repository has. A log without a config file counts: `issues new` works without one today, and such a repository keeps its tools, with the default policies. A kind the repository doesn't have contributes no tools, prompts, resources or skill. That is read when the server starts, like the policies. *Trade-off:* an agent can't start a repository's first log over MCP, as `adr mcp` allows today; `ark adr init` comes first.

| | Today | With this design |
| --- | --- | --- |
| Every policy on | 32 (adr 15, issues 17) | 26: 7 shared, 9 adr, 9 issues, `issues_ready` |
| `mcp_can_decide` off | 28 | 22 |
| A new kind adds | its writes, 5 reads and a server | its own verbs |

Write tools keep their names and inputs, except `adr_link`, `issues_link` and `issues_unlink`, which become `ark_link` and `ark_unlink`. Read tools change: `adr_get` and `issues_get` become `ark_show`, the other reads `ark_<verb>`. Agents learn the new names from the server's instructions and its served skills, which come at the server's own version (ADR-0032); the old read and link names aren't kept as aliases, since thirteen extra tools would undo the point, so a prompt that names one goes stale. The MCP prompts (`adr_draft_from_discussion`, `issues_from_discussion`, `issues_breakdown`) and resources (`adr://decision/{id}`, `adr://index`, `issues://issue/{id}`, `issues://index`, `issues://ready`) keep their names.

One tool per verb is kept, not one tool per kind with the verb as a parameter: that has fewer tools but hides the domain verbs in an enum, the generic-verb problem again. Evidence from recorded prompts and papercut reports can reopen it.

### Two ways to deliver the server

| | Package | Hosted |
| --- | --- | --- |
| Reached by | `npx -y @nikovirtala/ark@latest mcp` (stdio) | a URL (Streamable HTTP) |
| Needs | Node, a checkout, an install | nothing but sign-in |
| The log | the working tree it starts in | the server's clone of one repository |
| The person | `ARK_ON_BEHALF_OF`, else the git user (ADR-0007) | the signed-in identity |

This design makes the hosted server possible without building it: the package's server must be one a host can mount, and stay the same server when it is.

**A server per connection.** Today ledger's `serveMcp` builds one server per process, serves stdio until it closes, and reads the person and the fallback agent name from `process.env`. It becomes a factory: from the specs of the kinds it serves, a repository, a person and an agent name, it builds one server. The agent name is what a write is recorded under when the client sends no usable name. stdio is one caller, and passes `ARK_AGENT` as today. An HTTP host is another, as kiro-remote mounts its own server with the SDK's `createMcpHandler`, which builds a server per request and takes the principal from the request's auth info. Tools, policies and skills are built once.

**The repository is part of the connection,** not of each tool call (for example `…/mcp/nikovirtala/ark`), so tool inputs stay the same on both transports, and the kinds, listing conditions and policies come from that repository's config.

**What the hosted design must settle,** because each of these would break an accepted decision if guessed here:

- **The branch a session works on.** Writes must not reach the default branch directly, and a session must read its own writes: open an issue, then comment on it. So it reads and writes one branch, and the hosted design says what a session is when each request may get a fresh server, and how its writes become a pull request.
- **The order of writes.** Today a server runs its calls one at a time, so two writes through it never interleave. A host that builds a server per request gets a queue per request, so it has to put the writes to one branch in order itself.
- **Which version runs where.** ark's own repository runs the previous release (ADR-0017) and the ring runs `next` (ADR-0031), so the channel is chosen per repository, not `latest` for all.
- **Who the person is.** A verified email from the token becomes `on_behalf_of`, a second resolver next to ADR-0007's, needing its own ADR. The client's name is the client's claim, as it is today. A person whose token email differs from their local address loses the own-proposal rule (ADR-0013) between the two deliveries unless the two are tied together.
- **Committed indexes.** A log with `[log] index = "committed"`, as both of ark's own have, regenerates `index.md` with every write (ADR-0010), so any two branches that write to it conflict there. That's already true locally; a merge driver (proposed in f8nt1znv) treats the symptom, and GitHub doesn't run one. Concurrent hosted sessions make it the normal case. The cheap way out exists: `index = "none"`, the default, which draft and kiro-remote use. It costs the status and numbers people see when browsing the log on GitHub, and the numbers in shallow clones, so the hosted design decides whether hosting requires it or a view derived from the log is published some other way.
- **Access.** Sign-in (kiro-remote's OAuth facade, which the issue in #158 proposes to carve out, is the candidate), repository access per person, including `[[sources]]` the person may not read, and hosting itself.

### Skills

The server serves the skills of the kinds it serves, through the MCP Skills extension as ADR-0032 decided, at its own version: `skill://adr/SKILL.md` and `skill://issues/SKILL.md`, plus one short `skill://ark/SKILL.md` for the shared verbs and refs. A kind's skill names its verbs and points to the shared skill for reading and linking, so neither repeats the other.

Generic skills, the ones that aren't about ark's records (design-docs, plan-work, the prompt skills), stay in [nikovirtala/skills](https://github.com/nikovirtala/skills).

**The direction.** ark should grow into the tooling for the whole loop: the skills of every step and the entry skill that picks where to start, served by the same server as the records those steps leave. That's for a later design, once the loop has run with the records that exist. This design keeps the way open: a skill served by ark needs only an entry in the server's skill list.

### Versioning and release

`@nikovirtala/ark` has one version, starting at 0.1.0 as a new package, and a release publishes it when any kind changes. ADR-0001's reason for independent versions, not publishing unchanged packages, matters less with one package: what a consumer needs to know is whether a version reads its log, and that's the envelope and schema versions in every event, kept compatible by ADR-0030. Changesets entries name the kind they change, so the changelog still says what moved.

**The channels come first.** ADR-0029 (publish to `next`, promote to `latest`) and ADR-0031 (one ring repository runs `next`) are accepted, but not built. On 22 December 2026 `release.yml` publishes straight to `latest`, there is no `promote.yml`, npm has no `next` tag for adr, issues or ledger, `init` pins exact versions, and kiro-remote, the ring, pins 0.11.0. With one package a bad release reaches every kind, and the channels are the main thing that stops it, so building them is a precondition of ark's first release, not part of this design:

- `release.yml` publishes to `next`, and only there;
- `promote.yml` moves `latest` forward once ADR-0029's promotion checks pass, and back, with a trusted publisher that can only move dist-tags;
- `init` writes `@latest` MCP entries in repositories other than ark;
- a server compares its version with `latest` when it starts, and says so when it's behind.

0.1.0 then goes to `next`, and the ring moves over first, its entry set to `@nikovirtala/ark@next` by hand, so that ADR-0031's condition, no reproducible report from the ring, says something about ark. As ADR-0031 decided, promotion doesn't wait for a number of calls. Promotion to `latest` follows, and only after it are the old packages deprecated on npm, with a message naming `@nikovirtala/ark`, and the other repositories moved. The 0.0.0 placeholder that npm needs before a trusted publisher can be set up ([RELEASING.md](../../RELEASING.md)) holds `latest` until then, so `@latest` can't resolve to an unpromoted ark. The old packages' published versions keep working for the repositories pinned to them, and no shim release follows. ark's own tooling keeps running the previous release with exact pins (ADR-0017).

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

ark's own repository moves last, once ark's first release is promoted, because its tooling runs the previous release (ADR-0017). Its move also edits `[setup.pins]` in its two configs, which name adr and issues today. Between the merge of the packages and that move, the workspace has only `ark`, while the committed setup is still what adr and issues 0.12.0 wrote. So in that window CI checks the committed setup (R9) with the pinned releases' `init`, not the workspace's, and the release workflow's `self-update` job opens no pull request, because it finds no new adr or issues version.

### Prior art

- **gh** names commands by noun and the domain's verb (`gh pr merge`, `gh issue close`), which is the shape of the kind verbs. `gh issue list --label bug --assignee @me` is the shape of the filters.
- **kubectl** reads every kind with the same verbs and declares new kinds as data (CustomResourceDefinitions): the shape of the shared reads and declarations, though not of its generic writes.
- **GitHub's MCP server** ships the same tools both ways: a local server and a hosted one at a URL with OAuth sign-in and no install, which is the shape of the two deliveries here.
- **Multi-call binaries** such as BusyBox and git's `git-<command>` dispatch, where one program answers to several names, are the shape of the `adr` and `issues` aliases.

## Requirements

- **ARK-1** ark MUST be published as `@nikovirtala/ark`, with an `ark` binary.
- **ARK-2** The package MUST install `adr` and `issues` binaries that behave exactly as `ark adr` and `ark issues`.
- **ARK-3** ark MUST read the logs, config files and events written by adr and issues 0.12 without changing any file under them.
- **ARK-4** Every verb MUST be declared by its kind, with its names per surface, input, policies and description.
- **ARK-5** The CLI command and MCP tool of a declared verb MUST be generated from its declaration.
- **ARK-6** Every write command and write tool of adr and issues 0.12 MUST keep its name and input, except `adr_link`, `issues_link` and `issues_unlink`, which ARK-32 replaces.
- **ARK-7** `show`, `list`, `search`, `for`, `templates` and `link` MUST accept every kind the repository has.
- **ARK-8** `show`, `list`, `search` and `for` MUST return `ark-record/v1` documents: the same header fields for every kind, with what the kind's own command returns for that record under `data`.
- **ARK-9** The read commands of the `adr` and `issues` aliases MUST keep their text output and `--json` documents.
- **ARK-10** A bare number or id in a shared verb that still matches records of more than one kind, after `--kind` or the relation has narrowed it, MUST fail with exit 2 and list every match.
- **ARK-11** Adding a kind MUST NOT add a shared verb or a shared read tool.
- **ARK-12** A kind MAY declare a read verb of its own.
- **ARK-13** `ark link` MUST refuse a relation that the starting record's kind doesn't declare toward the target's kind.
- **ARK-14** An MCP tool MUST be listed only when its verb's listing condition holds at server start.
- **ARK-15** `issues reopen` MUST NOT have an MCP tool.
- **ARK-16** MCP call checks MUST run in the MCP server, not in the kind's library.
- **ARK-17** Log rules such as `accept_requires_human` MUST hold for every surface.
- **ARK-18** `ark mcp` MUST serve tools, prompts, resources and skills only for kinds the repository has: a config file, or at least one event under the kind's default root.
- **ARK-19** Each served skill MUST be served at the version of the server that serves it.
- **ARK-20** Kind modules MUST NOT import CLI or MCP code.
- **ARK-21** ledger MUST NOT be published from this repository once ark's first version is released.
- **ARK-22** `ark init` MUST replace the adr and issues MCP server entries it owns with one `ark` entry and remove their pieces from `ark-setup.lock`.
- **ARK-23** `ark init` MUST NOT change a skill file that its kind's hash list doesn't recognise, unless `--force` names it.
- **ARK-24** `ark init` and `ark doctor` MUST report a repository that still depends on `@nikovirtala/adr` or `@nikovirtala/issues`, naming the swap to `@nikovirtala/ark`.
- **ARK-25** `ark verify` MUST report the findings of every kind in one report.
- **ARK-26** A Changesets entry for ark SHOULD name the kinds it changes.
- **ARK-27** ark MUST NOT depend on `@nikovirtala/deployment`, nor deployment on ark.
- **ARK-28** `@nikovirtala/adr`, `@nikovirtala/issues` and `@nikovirtala/ledger` MUST be deprecated on npm, naming `@nikovirtala/ark`, once ark's first version is on `latest`.
- **ARK-29** The MCP server MUST list the same tools, prompts, resources and skills over stdio and over Streamable HTTP for the same repository, config and version.
- **ARK-30** A tool's input MUST be the same over both transports; a hosted connection names its repository outside the tool inputs.
- **ARK-31** The server MUST be built per connection, from the specs of the kinds it serves, a repository, a person and a fallback agent name given by its caller, never read from the process environment by the server itself.
- **ARK-32** `ark_link` and `ark_unlink` MUST take the inputs of the link tools they replace and return the starting kind's write document.
- **ARK-33** `ark unlink` MUST refuse a record whose kind has no event that removes a link.
- **ARK-34** `ark list` and `ark search` MUST return only records in their kind's active states unless `state` or `include_inactive` is given.
- **ARK-35** A filter a kind declares MUST become an optional input of `ark_list` and `ark_search`, and of no other tool.
- **ARK-36** A record whose kind doesn't declare a given filter MUST NOT match it.
- **ARK-37** `templates` MUST return `ark-templates/v1`: each kind's current templates document, under the kind's name.
- **ARK-38** `verify`, `index`, `sources`, `hooks run` and `hooks trailers` MUST act on every log through `ark`, and on that kind's log only through a kind.
- **ARK-39** `ark adr mcp` and `ark issues mcp` MUST exit 2 and name `ark mcp`.
- **ARK-40** `ark init` MUST rewrite the harness hook scripts it owns so that they run no command of `@nikovirtala/adr` or `@nikovirtala/issues`.
- **ARK-41** `ark hooks install` MUST remove the `adr` and `issues` registrations from the clone's hook shims and leave other tools' registrations in place.
- **ARK-42** `ark hooks install` MUST point the clone's `adr-index` and `issues-index` merge drivers at `@nikovirtala/ark`.
- **ARK-43** ark's first version MUST NOT be published before ADR-0029 is built: publishing to `next`, promotion after its checks and back, `@latest` entries from `init`, and the version check at server start.
- **ARK-44** ark's first version MUST NOT be promoted to `latest` before the ring repository's MCP configuration runs `@nikovirtala/ark@next` (ADR-0031).
- **ARK-45** The git hooks and merge drivers MUST NOT run an `ark` found on the PATH.
- **ARK-46** `ark init` and `ark mcp` MUST exit 2 in a repository with no kind, naming the commands that start one.
- **ARK-47** `ark list --since` MUST list records in every state unless `--state` is given, as an exception to ARK-34.
- **ARK-48** With `mcp_can_close = false` or `close_requires_human = true`, an agent's close MUST be refused on the CLI and over MCP, and reported by `verify`.
- **ARK-49** A CLI message that tells a person to write an issue number with its `?` MUST quote it.
- **ARK-50** `ark init` and `ark doctor` MUST name every permission rule in the harness settings they read that names the `adr` or `issues` MCP server.

## Worked examples

**draft moves over.** draft has adr and issues 0.10.0 as dev dependencies, and its Claude Code and Kiro MCP configs have two entries each, such as `npx -y @nikovirtala/adr@0.10.0 mcp`. Its adr log has the default `mcp_can_decide = false`. Its git hooks are its own: `.githooks/ark.sh` calls `node_modules/.bin/adr` and `node_modules/.bin/issues`. ark 0.1.0 is on `latest`, and someone runs `npx @nikovirtala/ark@latest init`.

Expected, after `init`:

- Each MCP config has one entry, `ark`, running `npx -y --prefer-online @nikovirtala/ark@latest mcp` with the same `ARK_AGENT` and `ARK_ON_BEHALF_OF`. The server lists 22 tools and serves three skills.
- `ark-setup.lock` loses `claude.mcp.adr`, `claude.mcp.issues`, `kiro.mcp.adr` and `kiro.mcp.issues` and gains `claude.mcp.ark` and `kiro.mcp.ark`. The hashes of the five hook scripts change (`claude.hook.session-start`, `claude.hook.before-edit`, and Kiro's `session-start`, `before-edit` and `protect-logs`). `claude.settings`, Kiro's three hook definitions and the two `gitattributes` pieces stay as they are.
- `.claude/skills/adr` and `.claude/skills/issues` are gone, `.kiro/skills` has `ark`, `adr` and `issues`, and the two AGENTS.md pointer lines name what exists.
- Both logs have `auto_commit` on, so there is one commit. It holds no file under `docs/adr/` or `docs/issues/`, and not `package.json`. init and `ark doctor` name the two old dependencies and the swap. Until the swap, `pnpm exec adr --version` prints 0.10.0, and the git hooks and CI run that release.

After `pnpm remove @nikovirtala/adr @nikovirtala/issues` and `pnpm add -DE @nikovirtala/ark@0.1.0` (with an entry in `minimumReleaseAgeExclude`, as draft has for adr and issues, if the release is younger than pnpm's minimum age), `pnpm exec adr --version` prints 0.1.0. `.githooks/ark.sh` and the CI steps `adr verify` and `issues verify` are unedited and each check their own log. `adr list` prints what 0.12.0 printed.

**A clone that has the old hooks.** A clone of a repository with both logs and committed indexes has `adr@0.12.0`, `issues@0.12.0` and `commitlint` registered in its hook shims, and the merge drivers `adr-index` and `issues-index`. It pulls the move and starts a session.

Expected: the shims register `ark@0.1.0` and `commitlint`. `git config merge.adr-index.driver` runs `ark adr index --merge` and falls back to `@nikovirtala/ark@0.1.0`, and `issues-index` does the same for issues. Starting a second session changes nothing.

**My open bugs.** A repository has ADR-0011 (superseded), ADR-0012 (accepted), and three issues labelled `type:bug`, all assigned to niko@example.com: `?12` (open), `?13` (in progress) and `?14` (closed). An agent acting for niko@example.com calls `ark_list`.

Expected:

| Input | Records, in order |
| --- | --- |
| `{}` | ADR-0012, `?13`, `?12`; each log reports one inactive record left out |
| `{"state": ["open"], "label": ["type:bug"], "assignee": ["me"]}` | `?12` |
| `{"label": ["type:bug"], "include_inactive": true}` | `?13`, `?12`, `?14` |
| `{"state": ["done"]}` | a usage error naming the states of adr and issues |

If `?14` was closed and ADR-0011 superseded since `main`, `ark list --since main` lists both, though neither is active.

**An agent asks to accept a decision and links an issue to it.** Same repository, `mcp_can_decide` off. An agent looks for `adr_accept`.

Expected: the tool isn't listed (ADR-0013). The person runs `adr accept k3f9q8a1`; once it reaches `main`, it's, say, ADR-0034. The agent calls `ark_link` with `?118`, `implements`, `ADR-0034`: issues declares that relation, so one `linked` event is appended under `?118`. `ark_show` for `ADR-0034` lists `implemented by ?118`, derived, with nothing written to the decision's log.

**A bare number.** `ark show 12` in a repository with both ADR-0012 and issue `?12`.

Expected: exit 2, `12 matches ADR-0012 and ?12; run ark adr show 12 or ark issues show 12, or write ADR-12 or '?12'`. Nothing is shown. `adr show 12` shows ADR-0012, as today.

**The same server, mounted over HTTP.** A test mounts the server for a fixture repository with both kinds in the SDK's HTTP handler and connects a client, and a second client starts `ark mcp` over stdio in the same checkout.

Expected: both list the same tools (26), three skills and the same server version; `ark_show` for `?1` returns the same document on both, byte for byte. The HTTP test passes the person and the agent name as the caller, and a write from a client that sends no name is recorded under that agent name. No environment variable is read.

**A new kind, if one comes.** A kind is declared under `src/kinds/<name>` with its events and two verbs, `record` and `revise` (illustrative; a real kind's verbs are its own design's).

Expected: `ark <name> record` and `ark <name> revise` exist; MCP gains `<name>_record` and `<name>_revise` only; `ark list` and `ark show` work on its records; no new package, binary, server entry or setup piece appears.

## Alternatives considered

**Do nothing: keep one package per kind.** Nothing moves, and independent versions stay. With only adr and issues, the cost today is the copied modules, two servers and ten duplicated read tools in every agent's context. What it can't give is what the loop asks for: one install, and reading and linking any record without knowing its kind. context was designed as a separate tool for exactly that, which would be a third package reading the other two. Rejected because the loop needs it now, with the two kinds that exist; every later kind would make it more expensive.

**One CLI, generic verbs.** `ark get adr 12`, `ark apply`, kinds as data, as kubectl does. The tool list never grows. Rejected for writes because the verbs carry the meaning: `ark adr accept 12` says what `ark event 12 accept` hides. Kept for reads, where the verb really is the same for every kind.

**A meta-package over the current packages.** `@nikovirtala/ark` depends on adr and issues and proxies both. Independent versions stay. Rejected: it gives one install but not shared reads, the copied code stays, and the cross-kind part has nowhere to live.

**Only the package, with a stdio-only server.** Smaller, and it leaves hosting for later anyway. But a server that reads its person from the process can't be mounted, and making it mountable later means reworking every kind's server. Rejected because the factory costs little now.

**Only the hosted server.** One version everywhere and no installs. Rejected: offline work, private networks and repositories a service shouldn't hold need the local server, and git hooks and CI run without a network service anyway.

**Release before the channels exist.** Publish 0.1.0 to `latest` and pin exact versions everywhere, as adr and issues do today. Nothing waits, and exact pins hold a bad release back. Rejected: every fix then needs a bump pull request in each repository, which ADR-0029 set out to end, and each repository's setup is rewritten a second time when the channels come.

**Everything in one package, deployment included.** One install for the whole loop, Ship included. Rejected: deployment brings the AWS SDK and CDK to every project, and is used as a library by pipelines, not as records. Shipping it with ark also creates the dependency the factory design rejected.

## Cross-cutting concerns

**Security.** One server holds the tools of every kind in the repository, where before a harness could start one. Listing and call checks are unchanged per verb, so `mcp_can_decide`, the own-proposal rule (ADR-0013) and the close policy (ADR-0014) hold, and reopen still has no tool. A bad release now reaches every kind at once. The `next` and `latest` gate (ADR-0029) and the ring (ADR-0031) are what stop it, and neither exists yet, so they're built before ark's first release (ARK-43, ARK-44). `@nikovirtala/ark` needs both npm trusted publisher configurations before its first release: one that publishes and one that only moves dist-tags (ADR-0029). An unscoped `ark` package already exists on npm, so docs and setup always write the scoped name.

**Hosted.** A hosted server would hold repository write access for everyone who uses it; least-privilege access, token audience checks and the write path are the hosted design's (see its list above).

**Bin collisions.** While both `@nikovirtala/adr` and `@nikovirtala/ark` are installed, two packages provide `adr` and `issues`; `init`, `doctor` and the deprecation message say to swap the old ones out.

**Privacy.** The package stores nothing new. A hosted server's clones and identities are its design's.

**Observability.** The server info and every served skill carry ark's version; `doctor` reports the kinds it found and anything `init` hasn't moved over.

**Agent use.** One server, fewer tools, the same write tool names apart from linking, one way to read any record, and the shared verbs taught once.

## Open questions

None. Q-1 to Q-4 were settled on 20 December 2026: the first release is 0.1.0; the old packages are only deprecated; `for`, `templates` and `unlink` are shared verbs; the old read tool names are not kept.
