# @nikovirtala/issues

## 0.12.0

### Minor Changes

- 496fbe1: `adr init --setup` and `issues init --setup` no longer write `.claude/skills/<tool>/SKILL.md`: Claude Code (2.1.331 or later) loads the skill that `adr mcp` and `issues mcp` serve through the MCP Skills extension, always at the version the server runs. Kiro keeps its file in `.kiro/skills/<tool>/SKILL.md`, since it isn't listed as supporting the extension. Rerunning `init --setup` in a repository set up by 0.11.0 or older removes the Claude Code copy init wrote (when its text is one a release wrote, so an edited copy stays, with a note naming `init --setup --force claude.skill.<tool>`), the emptied directories, and rewrites the `AGENTS.md` pointer line init wrote for it, in the current wording or in the one adr 0.4.0 to 0.8.0 and issues 0.5.0 to 0.8.0 wrote, to name the Kiro file, or `skill://<tool>/SKILL.md` when no file is written. Other skills in `.claude/skills` are never touched. `init --skill` still writes the file where asked: alone to `.claude/skills/<tool>`, with `--skill-dir` to that directory, with `--setup` for every chosen harness.
  
  `doctor` reports a leftover copy for a harness that loads served skills as `skill-redundant`, and a pointer line naming a SKILL.md that isn't there as `skill-pointer`; neither makes it exit 1. `skill-differs` stays for Kiro.
  
  ledger: `skillFileHarnesses` leaves out harnesses that load served skills (`loadsServedSkills`, with its cited source per harness), and exports `servedSkillHarnesses`, `servedSkillUri`, `retiredSkillCopies`, `setupSkillOption` and `isShippedSkill`. `ToolInitOptions.skill` gains `served` and `retire`; retired copies are reported in the result's `removed`. `DoctorSpec.skill` gains `shipped` and `pointer`, and `GapKind` gains `skill-redundant` and `skill-pointer`. `adr-init/v1` gains `removed` (as `issues-init/v1` has), and both list a removed copy there.

### Patch Changes

- Updated dependencies [496fbe1]
  - @nikovirtala/adr@0.12.0
  - @nikovirtala/ledger@0.21.0

## 0.11.0

### Minor Changes

- 960d8dc: The git hooks and the index merge driver now run where the tools are only run through `npx`. They looked for `adr` and `issues` in the work tree's `node_modules/.bin` and on the PATH, so a repository with no `package.json` (its MCP config runs `npx @nikovirtala/<tool>@<version>`) failed every commit and push, and every rebase that touched an index fell back to a text merge. After those two places, the shims and the driver now run the version the repository pins through `npx -y -p @nikovirtala/<tool>@<version>`. `hooks install` and `doctor --fix-clone` record that version (`[setup.pins]`, else the version the MCP config pins, else the running tool's) in each `# ark-register:` line and in the driver; a shim or driver without one, written by an older release, behaves as before. `doctor` reports a shim or driver that records another version than the pin, or none, as a `clone-hooks` or `clone-merge-driver` gap. ledger's `HookRegistration` gains `version`, `installHooks`, `installMergeDriver`, `mergeDriverCommand` and `installToolHooks` take one, `mergeDriverState` returns the version the driver records, and `arkRunLines` takes `versions`; ledger also exports `toolPin` and `runLinesVersions`.
- 00a5fb7: `adr mcp` and `issues mcp` now serve their agent skill through the MCP Skills extension (`io.modelcontextprotocol/skills`, SEP-2640), from the same text `init` writes, so a client that supports the extension (Claude Code) lists the skill of exactly the version it started, with no SKILL.md to keep in step. The server's instructions end with the skill's name and URI, and a client without the extension reads `skill://adr/SKILL.md` (or `skill://issues/SKILL.md`) with `resources/read`. The server info names the tool and its version. `init --skill` and `init --setup` still write the files for every harness. `doctor` reports an installed SKILL.md that differs from the one the installed version serves (`skill-differs`, never exit 1), with the fix.
  
  ledger's `serveMcp` moves to `@modelcontextprotocol/server` 2.4.0 (exact pin). A missing resource now answers -32602 instead of -32002, as the SDK answers it on every protocol revision. The capabilities say `listChanged: false` for tools, resources and prompts. `McpServerSpec` gains `skills`, `@nikovirtala/ledger/mcp` exports `skillUri`, `skillInstructions` and `SKILLS_CACHE_HINT`, `DoctorSpec` gains `skill`, `GapKind` gains `skill-differs`, and ledger exports `skillFileHarnesses`, `skillFileDirs` and `allSkillFileDirs`.

### Patch Changes

- Updated dependencies [960d8dc]
- Updated dependencies [00a5fb7]
  - @nikovirtala/adr@0.11.0
  - @nikovirtala/ledger@0.20.0

## 0.10.0

### Minor Changes

- c1c0ac2: A rebase, merge or cherry-pick of branches that each wrote an adr or issues log no longer stops on the log's generated `index.md`. `adr index --merge` and `issues index --merge` are git's merge driver for it: they find the commits git is merging, merge the log's other files in memory and render the index for the commit that results. `init --setup` writes `<root>/index.md merge=<tool>-index` to `.gitattributes` for a log with `[log] index = "committed"` (`--no-gitattributes` skips it), `hooks install` and `doctor --fix-clone` set `merge.<tool>-index` in the clone's git config (`hooks uninstall` removes it), and `doctor` reports a clone without it. Where the driver is missing, or can't tell what git is merging (`rebase --apply`, `am -3`, a lone `git cherry-pick` before git 2.44, a description both branches changed), git stops as before. ledger adds `identifyMerge`, `mergeLog`, `runLogIndexMerge`, `installMergeDriver`, `uninstallMergeDriver`, `mergeDriverState` and `commitsIndex`, `overlayTree` takes `deleted`, and `ToolHooksJson` gains `mergeDriver`.

### Patch Changes

- Updated dependencies [c1c0ac2]
  - @nikovirtala/adr@0.10.0
  - @nikovirtala/ledger@0.19.0

## 0.9.0

### Minor Changes

- c0ad875: `init --setup` writes a generic setup outside ark's own repository. It pins the version of the tool that runs, writes only that tool's pieces, writes no `prepare` script unless `--prepare` or the config asks (an existing one is kept and reported), writes no template on a rerun, and the generated text no longer names ark's records. What was particular to ark, the previous-release pins and the build-safe `prepare`, now comes from a `[setup]` table in the tool's config (`pins`, `prepare`, `note`). `doctor` reports a clone's missing git hooks with the fixing command and no longer asks for a prepare script nobody wanted. ledger drops `ARK_PINS`, `ArkPins` and `arkPrepare`, and adds `toolSetup` and `readSetupConfig`; the session-start hook asks for `issues ready` only when the repository has an issues log.

### Patch Changes

- Updated dependencies [c0ad875]
  - @nikovirtala/adr@0.9.0
  - @nikovirtala/ledger@0.18.0

## 0.8.0

### Minor Changes

- 5e85f56: `init --setup` now marks the log's events `linguist-generated` in `.gitattributes` (`docs/adr/events/** linguist-generated=true` for adr, `docs/issues/events/** linguist-generated=true` for issues, at the log's configured root), so GitHub folds them in pull request diffs as it does generated code. Like the other setup pieces it is owned line by line (`gitattributes.adr`, `gitattributes.issues`) and recorded in `ark-setup.lock`: every other line in `.gitattributes` is left alone, a rerun updates a line that still matches what `init` wrote, a line someone changed is left with the `init --force <piece>` note, and `doctor` reports a missing one. It is written even when no harness is detected. `--no-gitattributes` skips it.

### Patch Changes

- Updated dependencies [5e85f56]
  - @nikovirtala/ledger@0.17.0
  - @nikovirtala/adr@0.8.0

## 0.7.0

### Minor Changes

- 6fd2156: `adr init` and `issues init` write `[policy] auto_commit = true` in the config they create, so in a log they set up every write from the CLI or MCP commits, and `--no-commit` only stages. The built-in default stays `false`: a config without the key, including every config written before this release, keeps staging. `init` itself still commits only with `--commit`, or when a config it finds sets `auto_commit`.

### Patch Changes

- 36438a9: A write run at a terminal with `--commit` in a log whose config sets `[policy] auto_commit = true` ends with `hint: --commit isn't needed here: [policy] auto_commit = true commits every write` on stderr. Scripts, agents and `--json` don't get it, because stdin or stdout isn't a terminal there, and a flag passed on purpose to commit whatever the config says shouldn't nag. In `@nikovirtala/ledger/cli`, `runCli` prints the hints `commitChoice` gives.
- Updated dependencies [6fd2156]
- Updated dependencies [028d466]
- Updated dependencies [36438a9]
  - @nikovirtala/adr@0.7.0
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
  - @nikovirtala/adr@0.6.1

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
  - @nikovirtala/adr@0.6.0

## 0.5.6

### Patch Changes

- 46e346f: A committing `issues init` now commits the index of the tree it commits: with `[log] index = "committed"`, the `index.md` it writes lists only the issues in HEAD plus init's own files, not uncommitted issues in the work tree, and the work tree's copy is refreshed after the commit, as `adr init` does.
- 46e346f: `index.md` and `issues://index` list recently closed issues newest closed first, and the in-progress, ready, blocked and other open issues oldest first by the date in Since, the time each issue entered its state.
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
  - @nikovirtala/adr@0.5.10

## 0.5.5

### Patch Changes

- ecbc2fe: A `[[sources]]` entry may point at a SHA-256 repository. Each source cache uses its source's object format, and a cache whose format no longer matches its source is recreated. `Git.initBare` takes `{ objectFormat }`.
  
  Changed behaviour:
  - A SHA-256 source fetches, pins and reads instead of failing with `cannot fetch source … mismatched algorithms`.
  - A cache whose source changed object format is recreated, and its old pin is dropped instead of being served as stale.
- bbbcbb1: `issues list --source <name>`, `issues search --source <name>` and `adr list --source <name>` print only the `<name> not fetched` note for a `[[sources]]` entry that isn't fetched, without also saying that numbers are unavailable because there is no main branch.
- Updated dependencies [ecbc2fe]
- Updated dependencies [bbbcbb1]
- Updated dependencies [bbbcbb1]
  - @nikovirtala/ledger@0.13.0
  - @nikovirtala/adr@0.5.9

## 0.5.4

### Patch Changes

- 8d2f812: `adr search` and `issues search` (and `adr_search` and `issues_search`) show the matching heading as the excerpt when a word appears in the description only in a `#` heading, such as `## Consequences` or `## Done when`. Before, such a result printed an empty `( match)` line.
  
  Changed behaviour:
  - `results[].excerpt` in `adr-search/v1` and `issues-search/v1` is the heading line instead of `null` when headings hold the description's only hits.
- Updated dependencies [8d2f812]
  - @nikovirtala/adr@0.5.8

## 0.5.3

### Patch Changes

- 7e40dba: An issue's description no longer keeps empty optional sections. ledger's `renderTemplate` and `replaceSections` take `emptyOptional: "drop"`, which leaves an optional section without content out of a render, lets `replaceSections` remove one given empty text, and inserts an absent one in template order; the default `"keep"` behaves as before.
  
  Changed behaviour:
  - `issues new` and `issues_open` write no heading for an optional section without content, such as task's Notes or feature's Alternatives.
  - `issues edit --section <id>=` and `issues_update` with empty text remove an optional section, and text adds it back in the template's order.
  - `issues edit --title`/`--section` that commits refuses a description that fails template lint, such as an empty required section, as `issues new` does (exit 1, nothing written).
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
  - @nikovirtala/adr@0.5.7

## 0.5.2

### Patch Changes

- a8dbb8e: `adr init --skill` and `issues init --skill` add their `AGENTS.md` pointer when `--skill-dir` is the repository root and the other tool's pointer is already there. A line counts as naming the skill only when it holds the skill's path as a whole path, optionally after `./`, not as the end of a longer path: adr's `.claude/skills/adr/SKILL.md` no longer counts as naming `SKILL.md`.
  
  Changed behaviour:
  - A line that holds the skill's path only inside a longer path or URL, such as `foo/.claude/skills/issues/SKILL.md` or `SKILL.md.bak`, no longer keeps the pointer from being added.
- Updated dependencies [a8dbb8e]
  - @nikovirtala/adr@0.5.6

## 0.5.1

### Patch Changes

- 81e49d5: `adr list --since` and `issues list --since` (and so the post-merge hooks) list a subject's new events in log order, `(at, id)` as the fold applies them. Before, they were sorted by file path, so two events written in the same second could print in the wrong order, such as `[new: accepted, proposed]`. ledger exports `sortInLogOrder`, which sorts event paths that way by reading each file's `at` and `id` from a tree.
  
  Changed behaviour:
  - `since.events` in `adr-list/v1` and `issues-list/v1` is in log order, not path order.
- Updated dependencies [81e49d5]
  - @nikovirtala/ledger@0.11.0
  - @nikovirtala/adr@0.5.5

## 0.5.0

### Minor Changes

- 9ce02e5: Add the prompts issues_from_discussion and issues_breakdown to `issues mcp`, and `issues init --skill [--skill-dir <path>]`, which writes the agent skill (SKILL.md, by default `.claude/skills/issues/SKILL.md`, never overwritten) and a pointer line in AGENTS.md. The library exports `SKILL_MD`.
  
  Changed behaviour:
  - `issues-init/v1`'s `skill` is the SKILL.md path with `--skill`.

## 0.4.3

### Patch Changes

- 13f504e: Inside a git operation, first-parent history (`firstParentAdditions`, numbering's main-base lookup) and `refReader(…).list` tree listings are read once until the operation changes HEAD, a ref or the index, and `worktreeReader.list` hashes files through one `hash-object --stdin-paths` process instead of one per listing. One `issues comment` test spawns 186 git processes instead of 235 (428 before git operations). Results are unchanged.
- Updated dependencies [13f504e]
  - @nikovirtala/ledger@0.10.1
  - @nikovirtala/adr@0.5.4

## 0.4.2

### Patch Changes

- aed35b5: Every `adr` and `issues` library entry point, CLI command and MCP request now runs as one git operation, so the reads, index renders and verify of one command share one `cat-file --batch` process and the `isShallow` and `symbolicRef` answers until it changes HEAD, a ref or the index. Each MCP request gets its own operation, so nothing carries over between requests. The editor and the `adr accept` scope prompt drop what was cached. One `issues comment` test spawns 235 git processes instead of 338. Results are unchanged.
- 8bf9318: Git operations: `withGitOperation(fn)` runs `fn` as one git operation, in which every `Git` on the same repository and environment shares one `cat-file --batch` process for revision lookups and object reads, and the answers of `isShallow` and `symbolicRef`. A git command that can change HEAD, a ref or the index, run through any `Git` in the operation, drops all of it, as does `invalidateGitOperation()`; nothing is shared once `fn` settles, and a nested `withGitOperation` joins the outer one. `numberLog`, `projectNumbering` and `verifyLog` each run as a git operation, so `adr` and `issues` commands spawn fewer git processes: one `issues comment` test spawns 338 instead of 428. Results are unchanged.
- Updated dependencies [aed35b5]
- Updated dependencies [8bf9318]
  - @nikovirtala/ledger@0.10.0
  - @nikovirtala/adr@0.5.3

## 0.4.1

### Patch Changes

- 0fbf994: `compileKind` (and so `defineKind`) no longer loads ajv or compiles a kind's event-data schemas up front: each event type's schema is compiled on its first validation. `adr` and `issues` commands that validate no event, such as `--help`, start about 55–75ms faster. `CompiledKind` gains `compileAll()`, which compiles every data schema at once; call it in a kind's tests.
  
  Changed behaviour:
  - A data schema that ajv rejects (an unknown keyword in strict mode, for example) no longer makes `defineKind` or `compileKind` throw. The `KindDefinitionError` comes from the first `validate` of that event type, or from `compileAll()`. The other definition checks still throw at definition time.
- Updated dependencies [0fbf994]
  - @nikovirtala/ledger@0.9.0
  - @nikovirtala/adr@0.5.2

## 0.4.0

### Minor Changes

- 902f69c: Add `issues mcp`, an MCP server over stdio with the read tools issues_search, issues_get, issues_list, issues_ready, issues_for_path and issues_templates, and the resources `issues://index`, `issues://ready` and `issues://issue/{id}` (the id, the number, or `%3F<number>`). Tools return the CLI's `--json` documents; responses that show an issue lead with its state header, which names the canonical issue of a duplicate and the open blockers of a blocked issue. `issues_search` and `issues_list` take `source` and read it from the local cache. The library exports `listTemplates` (`issues-templates/v1`) and `renderIssueIndexText`.
- 166b3ab: Add the write tools to `issues mcp`: issues_open, issues_update, issues_comment, issues_start, issues_stop, issues_close, issues_link, issues_unlink, issues_label, issues_assign and issues_scope. Writes are recorded as the MCP client's agent, on behalf of `ARK_ON_BEHALF_OF` (else the git user, with a note), stage their files and commit only with `[policy] auto_commit`. issues_close is listed only when `[policy] mcp_can_close = true`; with `close_requires_human = true` it refuses agents (`issue/agent-closed`), and an agent's close needs a reason (`issue/agent-reason-required`). There is no reopen tool: reopening is left to people. issues_update refuses a description with unstaged changes.
  
  Changed behaviour:
  - `planEdit` and `editIssue` take `refuseIncomplete`: when set and the write commits, a description that fails template lint is refused instead of committed. The CLI doesn't set it.

## 0.3.0

### Minor Changes

- 1a82955: Add `issues search <query>… [--all] [--source <name>]`: every word must appear, ignoring case and accents, in an issue's id, number, title, description or comments. Open and in-progress issues only unless `--all`; a note counts the closed matches left out. `--source` searches a `[[sources]]` issue log from the local cache. `--json` prints `issues-search/v1`. The library exports `searchIssues`.
  
  Changed behaviour:
  - `list --source` naming a decision-log source now says `source <name> is a decision log; --source reads issue logs`.

### Patch Changes

- Updated dependencies [1a82955]
  - @nikovirtala/ledger@0.8.0
  - @nikovirtala/adr@0.5.1

## 0.2.0

### Minor Changes

- 4cc56e1: issues gets its guardrails. `issues hooks install | uninstall | print | run pre-commit | trailers` registers issues in ark's shared hook shims: pre-commit follows staged renames into scopes (`[hooks] scope_follow_renames`), checks `index.md` (or regenerates and stages it with `[hooks] index = "stage"`) and runs `verify --staged`; commit-msg adds one `Issue`/`Issue-Event` pair per staged issue and event type and `Issue: <current issue>`, and warns about "fixes ?N" without a staged close; pre-push runs `verify --fetch-sources`; post-merge runs the new `issues list --since ORIG_HEAD`, which lists issues closed, reopened or assigned to you since a revision. `[log] index = "committed"` is accepted: `issues index [--check] [--commit]` renders `index.md`, every write keeps it fresh in the same commit, and verify reports a stale one. `verify` checks scope globs (an error only for in-progress issues, so open issues may name planned code), `issue:` code anchors, and stale anchors naming closed issues; `verify --staged` checks every issue when a staged config, template or decision-log change touches them. References into other repositories are checked against ledger's source cache, with `verify --fetch-sources`, `issues sources fetch` and `issues list --source`. `issues scope --follow-renames` and `init`'s removal of an empty `.gitkeep` placeholder are new; the starter config writes `index = "none"` with a comment.
  
  Changed behaviour: default commit subjects name the issue by its title (`docs(issues): open "split the orders service"`, `docs(issues): close ?42 "split the orders service" as won't fix`), a commit sweeping in staged events of other types gets a covering subject (`link and scope ?42 "…"`), `edit`'s action is `edit`, and `unlink` says `from`. A custom `[commit] subject` that 0.1.x accepted is refused at config load if its fixed text leaves fewer than 20 characters for the title at the longest batch action (29 characters).

### Patch Changes

- Updated dependencies [4cc56e1]
- Updated dependencies [4cc56e1]
  - @nikovirtala/adr@0.5.0
  - @nikovirtala/ledger@0.7.0

## 0.1.1

### Patch Changes

- 44b0df4: A `--commit` that commits an issue's `opened` event now also commits that issue's staged description and template, and the staged events and description of any issue it references that isn't committed yet. Before, `new` without `--commit` followed by, say, `comment --commit` left the description staged, and `issues verify --ref HEAD` reported `body/missing` at that commit. `edit --commit` on an issue opened without `--commit` now takes its staged events too. The commit refuses with exit 2, before writing anything and naming the file, when one of those files has unstaged changes, isn't tracked or is missing. A committed issue's description is still never swept into an event commit.

## 0.1.0

### Minor Changes

- e53eae3: First release of issues: issue tracking kept as event logs in git, on ledger. It brings the issue kind in `@nikovirtala/issues/kind` (states `open`, `in-progress` and `closed`, the eleven event types, invariants and soft rules, the relations `depends-on`, `part-of`, `relates-to` and `implements` with derived `blocks`, `blocked`, `children`, `canonical` and ready work, numbers shown as `?42`, mutable descriptions); the library in `@nikovirtala/issues`; and the `issues` CLI with `init`, `new`, `edit`, `start`, `stop`, `close`, `reopen`, `assign`, `label`, `comment`, `link`, `unlink`, `scope`, `for`, `ready`, `work`, `list`, `show` and `verify`. `implements` links are checked against the repository's own decision log, read through `@nikovirtala/adr/kind`, so installing issues installs adr too.
  
  Not in 0.1.0: git hooks, a generated `index.md` (`[log] index = "committed"` is refused), checks over code, references into other repositories (stored, not checked), and the MCP server and agent skill.
