# @nikovirtala/adr

## 0.12.0

### Minor Changes

- 496fbe1: `adr init --setup` and `issues init --setup` no longer write `.claude/skills/<tool>/SKILL.md`: Claude Code (2.1.331 or later) loads the skill that `adr mcp` and `issues mcp` serve through the MCP Skills extension, always at the version the server runs. Kiro keeps its file in `.kiro/skills/<tool>/SKILL.md`, since it isn't listed as supporting the extension. Rerunning `init --setup` in a repository set up by 0.11.0 or older removes the Claude Code copy init wrote (when its text is one a release wrote, so an edited copy stays, with a note naming `init --setup --force claude.skill.<tool>`), the emptied directories, and rewrites the `AGENTS.md` pointer line init wrote for it, in the current wording or in the one adr 0.4.0 to 0.8.0 and issues 0.5.0 to 0.8.0 wrote, to name the Kiro file, or `skill://<tool>/SKILL.md` when no file is written. Other skills in `.claude/skills` are never touched. `init --skill` still writes the file where asked: alone to `.claude/skills/<tool>`, with `--skill-dir` to that directory, with `--setup` for every chosen harness.
  
  `doctor` reports a leftover copy for a harness that loads served skills as `skill-redundant`, and a pointer line naming a SKILL.md that isn't there as `skill-pointer`; neither makes it exit 1. `skill-differs` stays for Kiro.
  
  ledger: `skillFileHarnesses` leaves out harnesses that load served skills (`loadsServedSkills`, with its cited source per harness), and exports `servedSkillHarnesses`, `servedSkillUri`, `retiredSkillCopies`, `setupSkillOption` and `isShippedSkill`. `ToolInitOptions.skill` gains `served` and `retire`; retired copies are reported in the result's `removed`. `DoctorSpec.skill` gains `shipped` and `pointer`, and `GapKind` gains `skill-redundant` and `skill-pointer`. `adr-init/v1` gains `removed` (as `issues-init/v1` has), and both list a removed copy there.

### Patch Changes

- Updated dependencies [496fbe1]
  - @nikovirtala/ledger@0.21.0

## 0.11.0

### Minor Changes

- 960d8dc: The git hooks and the index merge driver now run where the tools are only run through `npx`. They looked for `adr` and `issues` in the work tree's `node_modules/.bin` and on the PATH, so a repository with no `package.json` (its MCP config runs `npx @nikovirtala/<tool>@<version>`) failed every commit and push, and every rebase that touched an index fell back to a text merge. After those two places, the shims and the driver now run the version the repository pins through `npx -y -p @nikovirtala/<tool>@<version>`. `hooks install` and `doctor --fix-clone` record that version (`[setup.pins]`, else the version the MCP config pins, else the running tool's) in each `# ark-register:` line and in the driver; a shim or driver without one, written by an older release, behaves as before. `doctor` reports a shim or driver that records another version than the pin, or none, as a `clone-hooks` or `clone-merge-driver` gap. ledger's `HookRegistration` gains `version`, `installHooks`, `installMergeDriver`, `mergeDriverCommand` and `installToolHooks` take one, `mergeDriverState` returns the version the driver records, and `arkRunLines` takes `versions`; ledger also exports `toolPin` and `runLinesVersions`.
- 00a5fb7: `adr mcp` and `issues mcp` now serve their agent skill through the MCP Skills extension (`io.modelcontextprotocol/skills`, SEP-2640), from the same text `init` writes, so a client that supports the extension (Claude Code) lists the skill of exactly the version it started, with no SKILL.md to keep in step. The server's instructions end with the skill's name and URI, and a client without the extension reads `skill://adr/SKILL.md` (or `skill://issues/SKILL.md`) with `resources/read`. The server info names the tool and its version. `init --skill` and `init --setup` still write the files for every harness. `doctor` reports an installed SKILL.md that differs from the one the installed version serves (`skill-differs`, never exit 1), with the fix.
  
  ledger's `serveMcp` moves to `@modelcontextprotocol/server` 2.4.0 (exact pin). A missing resource now answers -32602 instead of -32002, as the SDK answers it on every protocol revision. The capabilities say `listChanged: false` for tools, resources and prompts. `McpServerSpec` gains `skills`, `@nikovirtala/ledger/mcp` exports `skillUri`, `skillInstructions` and `SKILLS_CACHE_HINT`, `DoctorSpec` gains `skill`, `GapKind` gains `skill-differs`, and ledger exports `skillFileHarnesses`, `skillFileDirs` and `allSkillFileDirs`.

### Patch Changes

- Updated dependencies [960d8dc]
- Updated dependencies [00a5fb7]
  - @nikovirtala/ledger@0.20.0

## 0.10.0

### Minor Changes

- c1c0ac2: A rebase, merge or cherry-pick of branches that each wrote an adr or issues log no longer stops on the log's generated `index.md`. `adr index --merge` and `issues index --merge` are git's merge driver for it: they find the commits git is merging, merge the log's other files in memory and render the index for the commit that results. `init --setup` writes `<root>/index.md merge=<tool>-index` to `.gitattributes` for a log with `[log] index = "committed"` (`--no-gitattributes` skips it), `hooks install` and `doctor --fix-clone` set `merge.<tool>-index` in the clone's git config (`hooks uninstall` removes it), and `doctor` reports a clone without it. Where the driver is missing, or can't tell what git is merging (`rebase --apply`, `am -3`, a lone `git cherry-pick` before git 2.44, a description both branches changed), git stops as before. ledger adds `identifyMerge`, `mergeLog`, `runLogIndexMerge`, `installMergeDriver`, `uninstallMergeDriver`, `mergeDriverState` and `commitsIndex`, `overlayTree` takes `deleted`, and `ToolHooksJson` gains `mergeDriver`.

### Patch Changes

- Updated dependencies [c1c0ac2]
  - @nikovirtala/ledger@0.19.0

## 0.9.0

### Minor Changes

- c0ad875: `init --setup` writes a generic setup outside ark's own repository. It pins the version of the tool that runs, writes only that tool's pieces, writes no `prepare` script unless `--prepare` or the config asks (an existing one is kept and reported), writes no template on a rerun, and the generated text no longer names ark's records. What was particular to ark, the previous-release pins and the build-safe `prepare`, now comes from a `[setup]` table in the tool's config (`pins`, `prepare`, `note`). `doctor` reports a clone's missing git hooks with the fixing command and no longer asks for a prepare script nobody wanted. ledger drops `ARK_PINS`, `ArkPins` and `arkPrepare`, and adds `toolSetup` and `readSetupConfig`; the session-start hook asks for `issues ready` only when the repository has an issues log.

### Patch Changes

- Updated dependencies [c0ad875]
  - @nikovirtala/ledger@0.18.0

## 0.8.0

### Minor Changes

- 5e85f56: `init --setup` now marks the log's events `linguist-generated` in `.gitattributes` (`docs/adr/events/** linguist-generated=true` for adr, `docs/issues/events/** linguist-generated=true` for issues, at the log's configured root), so GitHub folds them in pull request diffs as it does generated code. Like the other setup pieces it is owned line by line (`gitattributes.adr`, `gitattributes.issues`) and recorded in `ark-setup.lock`: every other line in `.gitattributes` is left alone, a rerun updates a line that still matches what `init` wrote, a line someone changed is left with the `init --force <piece>` note, and `doctor` reports a missing one. It is written even when no harness is detected. `--no-gitattributes` skips it.

### Patch Changes

- Updated dependencies [5e85f56]
  - @nikovirtala/ledger@0.17.0

## 0.7.0

### Minor Changes

- 6fd2156: `adr init` and `issues init` write `[policy] auto_commit = true` in the config they create, so in a log they set up every write from the CLI or MCP commits, and `--no-commit` only stages. The built-in default stays `false`: a config without the key, including every config written before this release, keeps staging. `init` itself still commits only with `--commit`, or when a config it finds sets `auto_commit`.

### Patch Changes

- 36438a9: A write run at a terminal with `--commit` in a log whose config sets `[policy] auto_commit = true` ends with `hint: --commit isn't needed here: [policy] auto_commit = true commits every write` on stderr. Scripts, agents and `--json` don't get it, because stdin or stdout isn't a terminal there, and a flag passed on purpose to commit whatever the config says shouldn't nag. In `@nikovirtala/ledger/cli`, `runCli` prints the hints `commitChoice` gives.
- Updated dependencies [028d466]
- Updated dependencies [36438a9]
  - @nikovirtala/ledger@0.16.0

## 0.6.1

### Patch Changes

- f80cbdb: Make the agent setup that `init --setup` writes work the way Claude Code and Kiro run it. The 2026-11-14 audit found that none of it did, and that CI passed because the tests only compared bytes with ark's committed files.
  
  - Hook scripts are written and staged as 100755, and both harnesses run them as `sh <script>`, so a checkout that drops the execute bit still works. `doctor` reports a script that isn't executable (gap kind `not-executable`) with the fix, and a rerun of `init --setup` restores the bit.
  - An `ARK_ON_BEHALF_OF` that is still an unexpanded `${…}` placeholder counts as unset, so an MCP write attributes to the git identity instead of failing. The note names the setting that fixes it (Kiro: approve the variable under "Mcp Approved Env Vars"). Claude Code's `.mcp.json` passes `${ARK_ON_BEHALF_OF:-}`. `doctor` reports `ARK_ON_BEHALF_OF` per harness, and the READMEs say how to set it in each.
  - The before-edit hook hands Claude Code its records as `hookSpecificOutput.additionalContext` JSON, which is the only form Claude Code delivers for `PreToolUse`, covers `Edit`, `Write` and `NotebookEdit`, and says nothing when no record applies. Kiro gets plain stdout on its `write` group.
  - Direct edits to the logs are refused from any directory. Claude Code gets `Edit(/…)` deny rules anchored at the project (`Write(path)` rules never match), and Kiro gets a `PreToolUse` hook on `write` that blocks the edit and names the tool. The protected paths follow each tool's configured log root.
  - The session-start hook runs one `npm exec` instead of five `npx` calls, and resolves the main ref the way numbering does instead of assuming `origin/main`.
  
  `@nikovirtala/ledger` adds `HARNESS_RUNTIMES`, `claudeRuntime` and `kiroRuntime`, where each harness module declares how it runs a hook, how context must be emitted, how an edit is blocked, and the shape of its configs, plus `runHook`, `installToolStubs` and `repoFiles` in `@nikovirtala/ledger/testing`, so tests run the generated setup the way each harness does. `arkSetup` takes the logs to protect (`arkLogs`), `SetupPiece` can require an executable file, and `runDoctor` reports `environment` and the `not-executable` kind.
- Updated dependencies [f80cbdb]
  - @nikovirtala/ledger@0.15.1

## 0.6.0

### Minor Changes

- 0f1879c: Add a `doctor` command that reports gaps in a repository's agent setup. `adr doctor` and `issues doctor` check every piece the matching `init --setup` writes against what the installed tool would write, and report each gap with the command that fixes it: a piece that is `missing`, `outdated` (written by an older version of the tool), `changed` by someone, or a `wrong-version` MCP pin that names a version other than the installed one. `doctor` exits 1 when any piece is missing, and 0 otherwise; an outdated, changed or wrong-version piece is reported but does not fail. `--fix-clone` also installs this clone's git hooks (what can never be wrong to install), reusing the shared hook-install step, and says why it could not when another tool owns the hooks path.
  
  `@nikovirtala/ledger` adds `runDoctor`, `doctorCommand`, `pieceStates`, `setupPieces`, and the types `DoctorResult`, `DoctorSpec`, `Gap`, `GapKind` and `PieceState`. The check reuses the setup table and the ownership hashes in `ark-setup.lock`, so `doctor` and `init --setup` agree on what a complete setup is.
- 87342ff: `init` can now write the whole agent integration and is safe to rerun. With `--setup`, `adr init` and `issues init` write, for each detected harness (Claude Code and Kiro, by their config directories), the MCP server config, the session-start and before-edit hooks, Claude's permission deny rules, the agent skill per harness, and a `prepare` script, on top of the log and templates they already wrote. `init` owns only what it wrote — JSON entries under its own server or hook names, the lines it added to markdown, a skill file whole — and records a hash of each piece in a committed `ark-setup.lock` and a per-clone `<git common dir>/ark/setup.json`. A rerun writes what is missing, updates a piece that still matches what `init` last wrote, and leaves a piece someone else changed untouched with a note naming the file and `init --force <piece>`; a rerun with nothing to do leaves the working tree unchanged. Flags opt out only: `--no-mcp`, `--no-hooks`, `--harness claude|kiro`, and `--force <piece>`. MCP configs pin an exact published version and pass `ARK_ON_BEHALF_OF` through from the environment, never its value.
  
  `@nikovirtala/ledger` adds `applySetup`, `detectHarnesses`, `mcpStdioServer`, the ark setup builders (`arkSetup`, `arkServers`, `arkShared`, `arkPrepare`, `ARK_PINS`), and the types `ToolSetup`, `SetupPiece`, `Harness`, `HarnessShared` and `McpServerEntry`; `ToolInitOptions.setup` threads the setup through the shared `initToolLog`.
  
  Two init fixes that touch the same code land here too: the rollback in `initToolLog` only removes the files init wrote (no AGENTS.md restore), and a committing `adr init` that writes only `index.md` is titled `docs(adr): set up the decision log`.

### Patch Changes

- Updated dependencies [0f1879c]
- Updated dependencies [87342ff]
  - @nikovirtala/ledger@0.15.0

## 0.5.10

### Patch Changes

- d6f5cb9: `@nikovirtala/ledger` exports the git hook code and the editor adr and issues shared by copy: `hookRegistrations` lists a tool's hook commands in hook order, `toolHookCommands`, `installToolHooks`, `uninstallToolHooks`, `printToolHooks` and `toolHooksResult` are a tool's `hooks install`, `uninstall` and `print` with their `ToolHooksJson` document, `readCommitMessage` and `stagedEventTrailers` are the shared part of the `commit-msg` step, and `runPreCommitHook` is the `pre-commit` step, with the types `ToolHooksSpec`, `ToolHookRegistration`, `FollowRenames`, `PreCommitHookOptions` and `PreCommitHookResult`. `@nikovirtala/ledger/cli` exports the `hooksCommand` factory and `editorFromEnv` with its `Edit` type. `adr hooks`, `issues hooks` and both tools' editors now use them; their output, JSON documents and `--help` are unchanged.
- 20b06ed: `@nikovirtala/ledger` exports the index code adr and issues shared by copy: `renderLogIndex`, `unstagedLogFiles` and `unstagedIndexText` render a log's `index.md` and explain a stale staged copy, `logIndexCheck` and `runLogIndex` are the `index/stale` check and the `index` run, with the recovery hints `indexRerunHint`, `indexBeforeHint` and `indexAfterHint` and the types `ToolWriteOptions`, `LogIndexJson` and `IndexRun`, and `@nikovirtala/ledger/cli` exports the `indexCommand` factory. `adr index` and `issues index` now use them; their output, JSON documents and `--help` are unchanged.
- Updated dependencies [e2bfc24]
- Updated dependencies [c2e3c59]
- Updated dependencies [d6f5cb9]
- Updated dependencies [20b06ed]
- Updated dependencies [54e4e3c]
- Updated dependencies [cad0369]
- Updated dependencies [89f6231]
- Updated dependencies [3cfdbe8]
- Updated dependencies [46e346f]
- Updated dependencies [9e8f00b]
- Updated dependencies [73efa48]
  - @nikovirtala/ledger@0.14.0

## 0.5.9

### Patch Changes

- ecbc2fe: A `[[sources]]` entry may point at a SHA-256 repository. Each source cache uses its source's object format, and a cache whose format no longer matches its source is recreated. `Git.initBare` takes `{ objectFormat }`.
  
  Changed behaviour:
  - A SHA-256 source fetches, pins and reads instead of failing with `cannot fetch source … mismatched algorithms`.
  - A cache whose source changed object format is recreated, and its old pin is dropped instead of being served as stale.
- bbbcbb1: `adr list --source <name>` and `adr search --source <name>` say that a cached source's numbers come from its committed index, for example `numbers come from platform's committed index.md`, instead of calling the source a shallow clone.
- bbbcbb1: `issues list --source <name>`, `issues search --source <name>` and `adr list --source <name>` print only the `<name> not fetched` note for a `[[sources]]` entry that isn't fetched, without also saying that numbers are unavailable because there is no main branch.
- Updated dependencies [ecbc2fe]
  - @nikovirtala/ledger@0.13.0

## 0.5.8

### Patch Changes

- 8d2f812: `adr search` and `issues search` (and `adr_search` and `issues_search`) show the matching heading as the excerpt when a word appears in the description only in a `#` heading, such as `## Consequences` or `## Done when`. Before, such a result printed an empty `( match)` line.
  
  Changed behaviour:
  - `results[].excerpt` in `adr-search/v1` and `issues-search/v1` is the heading line instead of `null` when headings hold the description's only hits.

## 0.5.7

### Patch Changes

- 6b3e759: `issues <command> --help` describes every option: string options name their value (`--rel <rel>`, `--section <id>=<markdown>`), enumerated values and defaults are in the text, and `--no-commit`, `--no-edit` and `--no-comments` have their own rows. ledger's `CommandSpec` options are `CommandOption`s, which add `help`, `value` and `negatedHelp` for `runCli`'s command help; `COMMIT_OPTIONS` and `verifyCommand` describe their options, so adr's `--commit`, `--no-commit`, `-m` and `verify` options are described too.
  
  Changed behaviour:
  - The blocked warning says "Finish it first." when one open issue blocks, and "Finish them first." for more.
  - `issues show --history` and `issues_get` with `include_history` name on whose behalf an agent acted: `opened by kiro on behalf of <address>`.
- 9b3ce15: `issues list --source <name>`, `issues search --source <name>`, `adr list --source <name>` and `adr search --source <name>` say that a cached source has no committed `index.md` when that is why its numbers are unavailable, for example `issue numbers are unavailable (platform has no committed index.md); issues display by id`, instead of "no main branch". ledger exports `NO_INDEX_NUMBERING`, whose `reason` is `"no-index"`.
  
  Changed behaviour:
  - `numbering.reason` in `issues-list/v1` and `adr-list/v1` is `"no-index"` for a `--source` log without a committed index.
  - `adr search --source <name>` prints the note for such a source.
- Updated dependencies [7e40dba]
- Updated dependencies [6b3e759]
- Updated dependencies [9b3ce15]
  - @nikovirtala/ledger@0.12.0

## 0.5.6

### Patch Changes

- a8dbb8e: `adr init --skill` and `issues init --skill` add their `AGENTS.md` pointer when `--skill-dir` is the repository root and the other tool's pointer is already there. A line counts as naming the skill only when it holds the skill's path as a whole path, optionally after `./`, not as the end of a longer path: adr's `.claude/skills/adr/SKILL.md` no longer counts as naming `SKILL.md`.
  
  Changed behaviour:
  - A line that holds the skill's path only inside a longer path or URL, such as `foo/.claude/skills/issues/SKILL.md` or `SKILL.md.bak`, no longer keeps the pointer from being added.

## 0.5.5

### Patch Changes

- 81e49d5: `adr list --since` and `issues list --since` (and so the post-merge hooks) list a subject's new events in log order, `(at, id)` as the fold applies them. Before, they were sorted by file path, so two events written in the same second could print in the wrong order, such as `[new: accepted, proposed]`. ledger exports `sortInLogOrder`, which sorts event paths that way by reading each file's `at` and `id` from a tree.
  
  Changed behaviour:
  - `since.events` in `adr-list/v1` and `issues-list/v1` is in log order, not path order.
- Updated dependencies [81e49d5]
  - @nikovirtala/ledger@0.11.0

## 0.5.4

### Patch Changes

- 13f504e: Inside a git operation, first-parent history (`firstParentAdditions`, numbering's main-base lookup) and `refReader(…).list` tree listings are read once until the operation changes HEAD, a ref or the index, and `worktreeReader.list` hashes files through one `hash-object --stdin-paths` process instead of one per listing. One `issues comment` test spawns 186 git processes instead of 235 (428 before git operations). Results are unchanged.
- Updated dependencies [13f504e]
  - @nikovirtala/ledger@0.10.1

## 0.5.3

### Patch Changes

- aed35b5: Every `adr` and `issues` library entry point, CLI command and MCP request now runs as one git operation, so the reads, index renders and verify of one command share one `cat-file --batch` process and the `isShallow` and `symbolicRef` answers until it changes HEAD, a ref or the index. Each MCP request gets its own operation, so nothing carries over between requests. The editor and the `adr accept` scope prompt drop what was cached. One `issues comment` test spawns 235 git processes instead of 338. Results are unchanged.
- 8bf9318: Git operations: `withGitOperation(fn)` runs `fn` as one git operation, in which every `Git` on the same repository and environment shares one `cat-file --batch` process for revision lookups and object reads, and the answers of `isShallow` and `symbolicRef`. A git command that can change HEAD, a ref or the index, run through any `Git` in the operation, drops all of it, as does `invalidateGitOperation()`; nothing is shared once `fn` settles, and a nested `withGitOperation` joins the outer one. `numberLog`, `projectNumbering` and `verifyLog` each run as a git operation, so `adr` and `issues` commands spawn fewer git processes: one `issues comment` test spawns 338 instead of 428. Results are unchanged.
- Updated dependencies [aed35b5]
- Updated dependencies [8bf9318]
  - @nikovirtala/ledger@0.10.0

## 0.5.2

### Patch Changes

- 0fbf994: `compileKind` (and so `defineKind`) no longer loads ajv or compiles a kind's event-data schemas up front: each event type's schema is compiled on its first validation. `adr` and `issues` commands that validate no event, such as `--help`, start about 55–75ms faster. `CompiledKind` gains `compileAll()`, which compiles every data schema at once; call it in a kind's tests.
  
  Changed behaviour:
  - A data schema that ajv rejects (an unknown keyword in strict mode, for example) no longer makes `defineKind` or `compileKind` throw. The `KindDefinitionError` comes from the first `validate` of that event type, or from `compileAll()`. The other definition checks still throw at definition time.
- Updated dependencies [0fbf994]
  - @nikovirtala/ledger@0.9.0

## 0.5.1

### Patch Changes

- 1a82955: Add `foldText`, `searchTerms`, `countOccurrences` and `searchExcerpt` (and the `FoldedText` type) to ledger's root entry: the case- and accent-insensitive folding, query rules and excerpts of adr's search, shared so every ledger-based tool's search matches the same way. adr's search now uses them; its results and messages are unchanged.
- Updated dependencies [1a82955]
  - @nikovirtala/ledger@0.8.0

## 0.5.0

### Minor Changes

- 4cc56e1: References into other repositories' decision logs are checked against ledger's source cache: `adr verify` checks cached sources and warns once per uncached one (`sources/not-fetched`), `adr verify --fetch-sources` fetches first and exits 2 when a fetch fails, and `adr sources fetch` refreshes the cache (entries of other kinds are skipped). `adr list --source`, `adr search --source` and the MCP list tool read a cached source. `adr verify --staged` checks every decision when the staged changes touch `adr.toml` or the templates. A commit that sweeps in staged events of other types gets a subject naming them (`docs(adr): link and scope ADR-0003`, `update ADR-0003` beyond three verbs, or the title form of a swept-in status event), its trailers have one pair per decision and event type, and the shortened-title note names the 72-character limit of the description. Single-action subjects are unchanged.
  
  Changed behaviour:
  
  - A proposed decision's scope globs may name code that doesn't exist yet: `scope/glob-unmatched` is reported only for accepted decisions, and `adr accept` notes each glob that still matches nothing.
  - `verify` reports `decision/unknown-source` (error) for a qualified reference into a source that isn't in `[[sources]]`, which 0.4.0 skipped, so a log with such a reference starts failing.
  - The stricter `[[sources]] ref` rule of ledger.
  - The pre-push hook passes `--fetch-sources`; rerun `adr hooks install` to update an installed hook. With a configured source, pushing offline then exits 2; `git push --no-verify` skips it, and CI stays the guard.

### Patch Changes

- Updated dependencies [4cc56e1]
  - @nikovirtala/ledger@0.7.0

## 0.4.0

### Minor Changes

- ea9e696: Add `adr mcp`, an MCP server over stdio with the tools adr_search, adr_get, adr_list, adr_templates, adr_propose, adr_update_draft, adr_note, adr_link, adr_for_path, adr_scope and adr_withdraw, plus adr_accept, adr_reject, adr_deprecate and adr_supersede when `[policy] mcp_can_decide = true`; the resources `adr://index` and `adr://decision/{id}` (id, number or ADR-NNNN); and the prompt adr_draft_from_discussion. Tools return the same JSON documents as the CLI's `--json`. Add `adr search <query>… [--all]`, and `adr init --skill [--skill-dir <path>]`, which writes SKILL.md and a pointer line in AGENTS.md. New library functions: `searchDecisions`, `listTemplates`, `updateDraft`, `sourcesNote`, `SKILL_MD`.
  
  Changed behaviour:
  - `adr list`, `adr for` and `adr search` add a note (stderr and JSON `notes`) when `[[sources]]` are configured: only the local log is read until ark's step 4.
  - `adr-write/v1`'s `command` can be `"update"`; `adr-init/v1` gains `skill`; `DecisionsRead` gains `sources`.
  - Installing adr now installs `@modelcontextprotocol/sdk` through `@nikovirtala/ledger`.

### Patch Changes

- Updated dependencies [ea9e696]
  - @nikovirtala/ledger@0.6.0

## 0.3.0

### Minor Changes

- 9b2989b: adr phase 2b, "Guardrails". With `[log] index = "committed"`, `adr index` writes a generated
  `index.md` (accepted and proposed decisions, then inactive ones, with numbers, linked titles,
  status and date), every write keeps it fresh, `adr index --check` and `verify` check it, and
  `adr index --commit` commits it. Its numbers are projected: on a branch, the numbers its acceptances
  will get once it merges, after main's, also on a branch that merged main. A write notes when the
  staged `index.md` lists another decision's files that aren't staged. In a shallow clone, display
  numbers come from `index.md` in the commit being read, with a note; nothing is fetched
  automatically.
  
  `adr hooks install|uninstall|print|run|trailers` installs adr in ledger's shared hook shims:
  `pre-commit` runs rename following, the index step and `verify --staged`; `commit-msg` adds the
  `ADR:`/`ADR-Event:` trailers; `pre-push` verifies against the upstream (or `origin`'s default
  branch, or the whole log); `post-merge` runs the new `adr list --since ORIG_HEAD`, which lists the
  decisions with events added since a revision. `hooks print --manager lefthook|husky|pre-commit`
  prints the config for a hook manager instead. New config: `[hooks] scope_follow_renames`
  (`stage`, `warn`, `off`) and `[hooks] index` (`check`, `stage`).
  
  When git refuses a `--commit` (a hook, signing), adr saves the message to
  `<git dir>/ark/COMMIT_MSG` and prints the exact command that finishes the commit, why rerunning
  adr won't, and the notes the write would have reported.
  
  verify gains checks over code: `scope/glob-invalid`, `scope/glob-unmatched` for proposed and
  accepted decisions, `scope/anchor-missing`, `decision/governed-by-inactive` (a warning, or an
  error with `[verify] governed_by_inactive = "error"`) and the `decision/scope-narrowed` warning.
  
  ### Changed behaviour
  
  - `[log] index = "committed"` (accepted but unused in 0.2.0) now makes verify require a current
    `index.md`. Run `adr index` and commit it.
  - verify can fail on unmatched or invalid scope globs and dangling `adr:` anchors. Fix the globs
    or anchors, or exclude docs that show examples with `[scope] anchor_exclude`.
  - Deprecated decisions' globs no longer have to match files (`activeIn` is proposed and
    accepted).
  - A refused `--commit` exits 2 with `commit-failed` and the recovery hint instead of
    `git-failed`; the write stays staged. With `--json`, the `ark-error/v1` document also has the
    write's `notes`.
  - `adr scope --set <glob>` for a glob that matches no tracked file now notes that verify reports
    `scope/glob-unmatched` until a file matches, so with hooks installed its `--commit` fails in
    pre-commit.

### Patch Changes

- Updated dependencies [9b2989b]
  - @nikovirtala/ledger@0.5.0

## 0.2.0

### Minor Changes

- a28dbe8: adr phase 2a, "Commands and Scope". New commands: `init` (config and starter templates, never
  overwrites), `reject`, `withdraw`, `deprecate`, `note`, `link` (typed links, also to decisions in
  a configured source), `scope` (`--set`, `--add`, `--remove`, `--clear`, and `--follow-renames`,
  which updates globs for staged renames and only stages) and `for` (the decisions governing files,
  from scope globs and `adr:<id>` code anchors, with `--ref`). `accept --copy-scope` copies the scope
  of the decisions it supersedes; without the flag it asks on a terminal and otherwise prints the
  `adr scope` command.
  
  `--commit` writes Conventional Commits messages (`docs(adr): propose to <title>`,
  `docs(adr): decide to <title>`, `docs(adr): set the scope of ADR-0003`, …) from `[commit] subject`
  in `adr.toml`. The description starts with a lowercase letter and the rest keeps its natural
  casing. A long title is shortened with `Full title:` in the body, and `-m/--message` replaces the
  message; a message that ends in its own trailers gets adr's trailers appended to them.
  `[scope] anchor_keyword` and `anchor_exclude` configure code anchors. Agents can set
  `ARK_ON_BEHALF_OF=<email>` next to `ARK_AGENT`; without it, every agent write notes that
  `on_behalf_of` came from the git identity, and an invalid address exits 2. `--commit` checks for
  an author and a committer identity before writing anything.
  
  Fixes for 0.1.0: `new` by an agent tells it to ask a human to accept, `new` warns on stderr about
  unfilled sections, and `show` says "no globs recorded" with the `adr scope` command instead of
  "Applies to: none".
  
  ### Changed behaviour
  
  - `--commit` subjects are now Conventional Commits; the old `Propose decision <id>: <title>` and
    `Accept decision <id>: <title>` subjects are gone. The `ADR:`/`ADR-Event:` trailers are
    unchanged, so `git log --grep "ADR: <id>"` still works. To keep another form, set
    `[commit] subject` in `adr.toml`.
  - `adr new --no-edit --commit` (or `--commit` without an editor) with unfilled required sections
    now exits 1 and writes nothing. Pass every required section with `--section`, or drop
    `--commit` and edit the draft. After an editor, a draft that still has unfilled sections stays
    staged and isn't committed.

### Patch Changes

- Updated dependencies [a28dbe8]
  - @nikovirtala/ledger@0.4.0

## 0.1.0

### Minor Changes

- b241ce5: First release (adr phase 1, "Core"): the decision kind on ledger (`@nikovirtala/adr/kind`), the library the CLI and the later MCP server share, and the `adr` CLI with `new`, `accept`, `supersede`, `list`, `show` and `verify`. Decisions are event logs in git: status is computed from the events, accepted bodies are frozen by their hash, numbers are assigned when an acceptance lands on main, and supersession chains lead to the decision in force. Writes stage by default and commit only with `--commit` or `auto_commit`, with exact `ADR`/`ADR-Event` trailers.

### Patch Changes

- Updated dependencies [b241ce5]
  - @nikovirtala/ledger@0.3.0
