# @nikovirtala/ledger

## 0.21.1

### Patch Changes

- e0a2f1d: `serveMcp` runs on `@modelcontextprotocol/server` 2.6.0 (exact pin, from 2.4.0), and hands the served skills to the SDK through its `extensions` option, because the SDK deprecates `attach`. Tools, resources, prompts and skills answer as before. The SDK brings `@opentelemetry/api` as a new dependency; ark doesn't turn telemetry on.

## 0.21.0

### Minor Changes

- 496fbe1: `adr init --setup` and `issues init --setup` no longer write `.claude/skills/<tool>/SKILL.md`: Claude Code (2.1.331 or later) loads the skill that `adr mcp` and `issues mcp` serve through the MCP Skills extension, always at the version the server runs. Kiro keeps its file in `.kiro/skills/<tool>/SKILL.md`, since it isn't listed as supporting the extension. Rerunning `init --setup` in a repository set up by 0.11.0 or older removes the Claude Code copy init wrote (when its text is one a release wrote, so an edited copy stays, with a note naming `init --setup --force claude.skill.<tool>`), the emptied directories, and rewrites the `AGENTS.md` pointer line init wrote for it, in the current wording or in the one adr 0.4.0 to 0.8.0 and issues 0.5.0 to 0.8.0 wrote, to name the Kiro file, or `skill://<tool>/SKILL.md` when no file is written. Other skills in `.claude/skills` are never touched. `init --skill` still writes the file where asked: alone to `.claude/skills/<tool>`, with `--skill-dir` to that directory, with `--setup` for every chosen harness.
  
  `doctor` reports a leftover copy for a harness that loads served skills as `skill-redundant`, and a pointer line naming a SKILL.md that isn't there as `skill-pointer`; neither makes it exit 1. `skill-differs` stays for Kiro.
  
  ledger: `skillFileHarnesses` leaves out harnesses that load served skills (`loadsServedSkills`, with its cited source per harness), and exports `servedSkillHarnesses`, `servedSkillUri`, `retiredSkillCopies`, `setupSkillOption` and `isShippedSkill`. `ToolInitOptions.skill` gains `served` and `retire`; retired copies are reported in the result's `removed`. `DoctorSpec.skill` gains `shipped` and `pointer`, and `GapKind` gains `skill-redundant` and `skill-pointer`. `adr-init/v1` gains `removed` (as `issues-init/v1` has), and both list a removed copy there.

## 0.20.0

### Minor Changes

- 960d8dc: The git hooks and the index merge driver now run where the tools are only run through `npx`. They looked for `adr` and `issues` in the work tree's `node_modules/.bin` and on the PATH, so a repository with no `package.json` (its MCP config runs `npx @nikovirtala/<tool>@<version>`) failed every commit and push, and every rebase that touched an index fell back to a text merge. After those two places, the shims and the driver now run the version the repository pins through `npx -y -p @nikovirtala/<tool>@<version>`. `hooks install` and `doctor --fix-clone` record that version (`[setup.pins]`, else the version the MCP config pins, else the running tool's) in each `# ark-register:` line and in the driver; a shim or driver without one, written by an older release, behaves as before. `doctor` reports a shim or driver that records another version than the pin, or none, as a `clone-hooks` or `clone-merge-driver` gap. ledger's `HookRegistration` gains `version`, `installHooks`, `installMergeDriver`, `mergeDriverCommand` and `installToolHooks` take one, `mergeDriverState` returns the version the driver records, and `arkRunLines` takes `versions`; ledger also exports `toolPin` and `runLinesVersions`.
- 00a5fb7: `adr mcp` and `issues mcp` now serve their agent skill through the MCP Skills extension (`io.modelcontextprotocol/skills`, SEP-2640), from the same text `init` writes, so a client that supports the extension (Claude Code) lists the skill of exactly the version it started, with no SKILL.md to keep in step. The server's instructions end with the skill's name and URI, and a client without the extension reads `skill://adr/SKILL.md` (or `skill://issues/SKILL.md`) with `resources/read`. The server info names the tool and its version. `init --skill` and `init --setup` still write the files for every harness. `doctor` reports an installed SKILL.md that differs from the one the installed version serves (`skill-differs`, never exit 1), with the fix.
  
  ledger's `serveMcp` moves to `@modelcontextprotocol/server` 2.4.0 (exact pin). A missing resource now answers -32602 instead of -32002, as the SDK answers it on every protocol revision. The capabilities say `listChanged: false` for tools, resources and prompts. `McpServerSpec` gains `skills`, `@nikovirtala/ledger/mcp` exports `skillUri`, `skillInstructions` and `SKILLS_CACHE_HINT`, `DoctorSpec` gains `skill`, `GapKind` gains `skill-differs`, and ledger exports `skillFileHarnesses`, `skillFileDirs` and `allSkillFileDirs`.

## 0.19.0

### Minor Changes

- c1c0ac2: A rebase, merge or cherry-pick of branches that each wrote an adr or issues log no longer stops on the log's generated `index.md`. `adr index --merge` and `issues index --merge` are git's merge driver for it: they find the commits git is merging, merge the log's other files in memory and render the index for the commit that results. `init --setup` writes `<root>/index.md merge=<tool>-index` to `.gitattributes` for a log with `[log] index = "committed"` (`--no-gitattributes` skips it), `hooks install` and `doctor --fix-clone` set `merge.<tool>-index` in the clone's git config (`hooks uninstall` removes it), and `doctor` reports a clone without it. Where the driver is missing, or can't tell what git is merging (`rebase --apply`, `am -3`, a lone `git cherry-pick` before git 2.44, a description both branches changed), git stops as before. ledger adds `identifyMerge`, `mergeLog`, `runLogIndexMerge`, `installMergeDriver`, `uninstallMergeDriver`, `mergeDriverState` and `commitsIndex`, `overlayTree` takes `deleted`, and `ToolHooksJson` gains `mergeDriver`.

## 0.18.0

### Minor Changes

- c0ad875: `init --setup` writes a generic setup outside ark's own repository. It pins the version of the tool that runs, writes only that tool's pieces, writes no `prepare` script unless `--prepare` or the config asks (an existing one is kept and reported), writes no template on a rerun, and the generated text no longer names ark's records. What was particular to ark, the previous-release pins and the build-safe `prepare`, now comes from a `[setup]` table in the tool's config (`pins`, `prepare`, `note`). `doctor` reports a clone's missing git hooks with the fixing command and no longer asks for a prepare script nobody wanted. ledger drops `ARK_PINS`, `ArkPins` and `arkPrepare`, and adds `toolSetup` and `readSetupConfig`; the session-start hook asks for `issues ready` only when the repository has an issues log.

## 0.17.0

### Minor Changes

- 5e85f56: `init --setup` now marks the log's events `linguist-generated` in `.gitattributes` (`docs/adr/events/** linguist-generated=true` for adr, `docs/issues/events/** linguist-generated=true` for issues, at the log's configured root), so GitHub folds them in pull request diffs as it does generated code. Like the other setup pieces it is owned line by line (`gitattributes.adr`, `gitattributes.issues`) and recorded in `ark-setup.lock`: every other line in `.gitattributes` is left alone, a rerun updates a line that still matches what `init` wrote, a line someone changed is left with the `init --force <piece>` note, and `doctor` reports a missing one. It is written even when no harness is detected. `--no-gitattributes` skips it.

## 0.16.0

### Minor Changes

- 36438a9: A write run at a terminal with `--commit` in a log whose config sets `[policy] auto_commit = true` ends with `hint: --commit isn't needed here: [policy] auto_commit = true commits every write` on stderr. Scripts, agents and `--json` don't get it, because stdin or stdout isn't a terminal there, and a flag passed on purpose to commit whatever the config says shouldn't nag. In `@nikovirtala/ledger/cli`, `runCli` prints the hints `commitChoice` gives.

### Patch Changes

- 028d466: `init --setup` with a commit (`--commit` or `[policy] auto_commit`) no longer fails with `git commit failed (exit 128)` when a rerun has nothing to update: it writes nothing and commits nothing.

## 0.15.1

### Patch Changes

- f80cbdb: Make the agent setup that `init --setup` writes work the way Claude Code and Kiro run it. The 2026-11-14 audit found that none of it did, and that CI passed because the tests only compared bytes with ark's committed files.
  
  - Hook scripts are written and staged as 100755, and both harnesses run them as `sh <script>`, so a checkout that drops the execute bit still works. `doctor` reports a script that isn't executable (gap kind `not-executable`) with the fix, and a rerun of `init --setup` restores the bit.
  - An `ARK_ON_BEHALF_OF` that is still an unexpanded `${…}` placeholder counts as unset, so an MCP write attributes to the git identity instead of failing. The note names the setting that fixes it (Kiro: approve the variable under "Mcp Approved Env Vars"). Claude Code's `.mcp.json` passes `${ARK_ON_BEHALF_OF:-}`. `doctor` reports `ARK_ON_BEHALF_OF` per harness, and the READMEs say how to set it in each.
  - The before-edit hook hands Claude Code its records as `hookSpecificOutput.additionalContext` JSON, which is the only form Claude Code delivers for `PreToolUse`, covers `Edit`, `Write` and `NotebookEdit`, and says nothing when no record applies. Kiro gets plain stdout on its `write` group.
  - Direct edits to the logs are refused from any directory. Claude Code gets `Edit(/…)` deny rules anchored at the project (`Write(path)` rules never match), and Kiro gets a `PreToolUse` hook on `write` that blocks the edit and names the tool. The protected paths follow each tool's configured log root.
  - The session-start hook runs one `npm exec` instead of five `npx` calls, and resolves the main ref the way numbering does instead of assuming `origin/main`.
  
  `@nikovirtala/ledger` adds `HARNESS_RUNTIMES`, `claudeRuntime` and `kiroRuntime`, where each harness module declares how it runs a hook, how context must be emitted, how an edit is blocked, and the shape of its configs, plus `runHook`, `installToolStubs` and `repoFiles` in `@nikovirtala/ledger/testing`, so tests run the generated setup the way each harness does. `arkSetup` takes the logs to protect (`arkLogs`), `SetupPiece` can require an executable file, and `runDoctor` reports `environment` and the `not-executable` kind.

## 0.15.0

### Minor Changes

- 0f1879c: Add a `doctor` command that reports gaps in a repository's agent setup. `adr doctor` and `issues doctor` check every piece the matching `init --setup` writes against what the installed tool would write, and report each gap with the command that fixes it: a piece that is `missing`, `outdated` (written by an older version of the tool), `changed` by someone, or a `wrong-version` MCP pin that names a version other than the installed one. `doctor` exits 1 when any piece is missing, and 0 otherwise; an outdated, changed or wrong-version piece is reported but does not fail. `--fix-clone` also installs this clone's git hooks (what can never be wrong to install), reusing the shared hook-install step, and says why it could not when another tool owns the hooks path.
  
  `@nikovirtala/ledger` adds `runDoctor`, `doctorCommand`, `pieceStates`, `setupPieces`, and the types `DoctorResult`, `DoctorSpec`, `Gap`, `GapKind` and `PieceState`. The check reuses the setup table and the ownership hashes in `ark-setup.lock`, so `doctor` and `init --setup` agree on what a complete setup is.
- 87342ff: `init` can now write the whole agent integration and is safe to rerun. With `--setup`, `adr init` and `issues init` write, for each detected harness (Claude Code and Kiro, by their config directories), the MCP server config, the session-start and before-edit hooks, Claude's permission deny rules, the agent skill per harness, and a `prepare` script, on top of the log and templates they already wrote. `init` owns only what it wrote — JSON entries under its own server or hook names, the lines it added to markdown, a skill file whole — and records a hash of each piece in a committed `ark-setup.lock` and a per-clone `<git common dir>/ark/setup.json`. A rerun writes what is missing, updates a piece that still matches what `init` last wrote, and leaves a piece someone else changed untouched with a note naming the file and `init --force <piece>`; a rerun with nothing to do leaves the working tree unchanged. Flags opt out only: `--no-mcp`, `--no-hooks`, `--harness claude|kiro`, and `--force <piece>`. MCP configs pin an exact published version and pass `ARK_ON_BEHALF_OF` through from the environment, never its value.
  
  `@nikovirtala/ledger` adds `applySetup`, `detectHarnesses`, `mcpStdioServer`, the ark setup builders (`arkSetup`, `arkServers`, `arkShared`, `arkPrepare`, `ARK_PINS`), and the types `ToolSetup`, `SetupPiece`, `Harness`, `HarnessShared` and `McpServerEntry`; `ToolInitOptions.setup` threads the setup through the shared `initToolLog`.
  
  Two init fixes that touch the same code land here too: the rollback in `initToolLog` only removes the files init wrote (no AGENTS.md restore), and a committing `adr init` that writes only `index.md` is titled `docs(adr): set up the decision log`.

## 0.14.0

### Minor Changes

- e2bfc24: `@nikovirtala/ledger` exports the apply step adr and issues shared by copy: `applyPlan(log, plan, o)` refuses a commit whose scope has unstaged or untracked paths, writes a `WritePlan`'s files and events (rolling them back if a write fails), stages them, runs the editor step (`AfterStage`), keeps a committed `index.md` fresh and commits with exact trailers, returning an `AppliedPlan`. A tool passes its trailer keys, its words (`tool`, `noun`, `plural`), an optional `scope` that widens the commit scope, and when and from which bytes the index is rendered again after the editor step (`rerenderAfterEdit`, `afterEditBytes`); `compose` gets a `ComposeInput` and `index` is an `IndexRender`. `unstagedIndexNote` is the note for a staged index only the work tree's render matches, and `WRITE_RERUN` the recovery hint's sentence on rerunning a write. adr and issues now use these instead of their own copies; what they write, commit and print is unchanged.
- c2e3c59: `@nikovirtala/ledger` exports `toolConfigReader`, a reader of a `<tool>.toml` whose errors name the file and key, `parseSharedKeys`, which validates the keys every tool config has (`[log] default_template`, `main_branch` and `index`, `[policy] auto_commit`, `[verify] fail_on`, `[scope] anchor_keyword` and `anchor_exclude`, `[hooks] scope_follow_renames` and `index`, and `[commit] subject`), and `parseNumberingKeys`, which validates only `[log] main_branch` and `index`. adr and issues now use these instead of their own copies; they accept and refuse the same values as before.
- d6f5cb9: `@nikovirtala/ledger` exports the git hook code and the editor adr and issues shared by copy: `hookRegistrations` lists a tool's hook commands in hook order, `toolHookCommands`, `installToolHooks`, `uninstallToolHooks`, `printToolHooks` and `toolHooksResult` are a tool's `hooks install`, `uninstall` and `print` with their `ToolHooksJson` document, `readCommitMessage` and `stagedEventTrailers` are the shared part of the `commit-msg` step, and `runPreCommitHook` is the `pre-commit` step, with the types `ToolHooksSpec`, `ToolHookRegistration`, `FollowRenames`, `PreCommitHookOptions` and `PreCommitHookResult`. `@nikovirtala/ledger/cli` exports the `hooksCommand` factory and `editorFromEnv` with its `Edit` type. `adr hooks`, `issues hooks` and both tools' editors now use them; their output, JSON documents and `--help` are unchanged.
- 20b06ed: `@nikovirtala/ledger` exports the index code adr and issues shared by copy: `renderLogIndex`, `unstagedLogFiles` and `unstagedIndexText` render a log's `index.md` and explain a stale staged copy, `logIndexCheck` and `runLogIndex` are the `index/stale` check and the `index` run, with the recovery hints `indexRerunHint`, `indexBeforeHint` and `indexAfterHint` and the types `ToolWriteOptions`, `LogIndexJson` and `IndexRun`, and `@nikovirtala/ledger/cli` exports the `indexCommand` factory. `adr index` and `issues index` now use them; their output, JSON documents and `--help` are unchanged.
- 54e4e3c: `@nikovirtala/ledger` exports `initToolLog`, the `init` steps adr and issues shared by copy: config placement, built-in templates, the committed `index.md` with its recovery hint and refresh, the agent skill and the `AGENTS.md` pointer with their checks and rollback, the optional empty `.gitkeep` removal and the commit, with the types `ToolInitSpec`, `ToolInitOptions` and `ToolInitResult`, and `namesSkill`, which tells whether a text names the skill's path. `adr init` and `issues init` now use them; their output, JSON documents and `--help` are unchanged.
- cad0369: `@nikovirtala/ledger` exports the read side a tool builds its commands on: `readKindLog` (load, fold, the read checks and the projection of a kind's log), `numberToolLog` (display numbers with the committed-index fallback in a shallow clone), `changedSince`, `unavailableReason`, `numberingJson`, `eventsInFoldOrder`, `readSourceLog` (a `--source` read from the local cache), `readSourceSubjects` (a cached source's subjects as `ForeignSubject`s) and the `ForeignSubject` type. adr and issues now use these instead of their own copies; what `list`, `show`, `search` and `for` print, with and without `--source`, is unchanged.
- 89f6231: `@nikovirtala/ledger/mcp` exports the MCP input schemas a tool's server shares (`McpSchema`, `MAX_ID`, `ID`, `TEXT`, `SECTIONS`, `GLOBS`, `SOURCE`, `object`, `READ`, `WRITE`), the argument readers (`str`, `strings`, `sectionsOf`, `doc`) and `checkResourceId`, the id-length guard of a resource template. adr's and issues' MCP servers now use these instead of their own copies; the inputs they accept and the messages they give are unchanged.
- 3cfdbe8: `@nikovirtala/ledger` exports `lookupPaths`, the path handling behind a tool's `for` command (path checks, tracked detection, anchor scan and unresolved anchors), and `listKindTemplates`, the template listing behind a tool's `_templates` tool. adr and issues now use these instead of their own copies; what `adr for`, `issues for`, `adr_templates` and `issues_templates` return is unchanged.
- 46e346f: `@nikovirtala/ledger` exports `indexNumbering`, which turns the numbers read from a committed index (`readIndexNumbers`) into the numbering a tool displays, and `SOURCE_NAME` and `isSourceName`, the pattern and check for a `[[sources]]` name. adr and issues now use these instead of their own copies; what they accept and print is unchanged.
- 9e8f00b: `@nikovirtala/ledger` exports the write driver adr and issues shared by copy: `runWrite(o)` checks the work tree (`checkWorkTree`) and, when committing, the git identity (`checkCommitIdentity`), plans on a fresh read with `planContext` (`PlanContext`), reports a refusal (`PlanRefusal`), a plan with nothing to write or a `dryRun` without touching the repository, refuses a commit without commit parts with `requireCommitParts`, applies a `DriverPlan` with one retry on `EventExistsError`, and reports a `WriteOutcome` with the views `viewsAfter` reads again after a commit and the notes in a fixed order; each tool builds its own JSON document from it. `editorStep` is the editor step of `new` (`EditorStepOptions`, `DraftFile`), and `readIfPresent` and `sameBytes` the file helpers it uses. adr and issues now use these instead of their own copies; what they write, commit and print is unchanged.
- 73efa48: `@nikovirtala/ledger` exports the plan helpers adr and issues shared by copy: `checkText` (with `MAX_TEXT_BYTES`) and `checkReason` check text arguments, `subjectView` and `refusal` give a subject's view or a refusal finding, `newEvent`, `eventFiles` and `eventPairs` build a write's events, their files and their trailers, `precheck` returns the findings a write adds (compared by `findingKey`), `chooseTemplate` picks the template `new` uses, `unmatchedGlobs` lists globs that match no file, and `followRenamesChanges` (with `StagedRenames`) is the loop of `--follow-renames`. `stagedEventRefs` gives the (subject, type) refs of the event files among some paths. adr and issues now use these instead of their own copies; what they write, commit and print is unchanged.

## 0.13.0

### Minor Changes

- ecbc2fe: A `[[sources]]` entry may point at a SHA-256 repository. Each source cache uses its source's object format, and a cache whose format no longer matches its source is recreated. `Git.initBare` takes `{ objectFormat }`.
  
  Changed behaviour:
  - A SHA-256 source fetches, pins and reads instead of failing with `cannot fetch source … mismatched algorithms`.
  - A cache whose source changed object format is recreated, and its old pin is dropped instead of being served as stale.

## 0.12.0

### Minor Changes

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

## 0.11.0

### Minor Changes

- 81e49d5: `adr list --since` and `issues list --since` (and so the post-merge hooks) list a subject's new events in log order, `(at, id)` as the fold applies them. Before, they were sorted by file path, so two events written in the same second could print in the wrong order, such as `[new: accepted, proposed]`. ledger exports `sortInLogOrder`, which sorts event paths that way by reading each file's `at` and `id` from a tree.
  
  Changed behaviour:
  - `since.events` in `adr-list/v1` and `issues-list/v1` is in log order, not path order.

## 0.10.1

### Patch Changes

- 13f504e: Inside a git operation, first-parent history (`firstParentAdditions`, numbering's main-base lookup) and `refReader(…).list` tree listings are read once until the operation changes HEAD, a ref or the index, and `worktreeReader.list` hashes files through one `hash-object --stdin-paths` process instead of one per listing. One `issues comment` test spawns 186 git processes instead of 235 (428 before git operations). Results are unchanged.

## 0.10.0

### Minor Changes

- 8bf9318: Git operations: `withGitOperation(fn)` runs `fn` as one git operation, in which every `Git` on the same repository and environment shares one `cat-file --batch` process for revision lookups and object reads, and the answers of `isShallow` and `symbolicRef`. A git command that can change HEAD, a ref or the index, run through any `Git` in the operation, drops all of it, as does `invalidateGitOperation()`; nothing is shared once `fn` settles, and a nested `withGitOperation` joins the outer one. `numberLog`, `projectNumbering` and `verifyLog` each run as a git operation, so `adr` and `issues` commands spawn fewer git processes: one `issues comment` test spawns 338 instead of 428. Results are unchanged.

### Patch Changes

- aed35b5: Every `adr` and `issues` library entry point, CLI command and MCP request now runs as one git operation, so the reads, index renders and verify of one command share one `cat-file --batch` process and the `isShallow` and `symbolicRef` answers until it changes HEAD, a ref or the index. Each MCP request gets its own operation, so nothing carries over between requests. The editor and the `adr accept` scope prompt drop what was cached. One `issues comment` test spawns 235 git processes instead of 338. Results are unchanged.

## 0.9.0

### Minor Changes

- 0fbf994: `compileKind` (and so `defineKind`) no longer loads ajv or compiles a kind's event-data schemas up front: each event type's schema is compiled on its first validation. `adr` and `issues` commands that validate no event, such as `--help`, start about 55–75ms faster. `CompiledKind` gains `compileAll()`, which compiles every data schema at once; call it in a kind's tests.
  
  Changed behaviour:
  - A data schema that ajv rejects (an unknown keyword in strict mode, for example) no longer makes `defineKind` or `compileKind` throw. The `KindDefinitionError` comes from the first `validate` of that event type, or from `compileAll()`. The other definition checks still throw at definition time.

## 0.8.1

### Patch Changes

- 48e84f3: `serializeEvent` writes event YAML that `biome format` (2.6.2) leaves as it is, so the commit that adds an event passes `biome check`. Event files already written don't change, and strings other than the ones below are written as before.
  
  Changed behaviour:
  
  - A string with both quote kinds that needs quoting is single-quoted (`'it''s: "both"'`) instead of double-quoted with `\"` escapes.
  - A multi-line string with an empty first line, two or more trailing newlines, or a line of only spaces and tabs is double-quoted with `\n` escapes instead of written as a block scalar. Before, biome stripped such lines' whitespace, and `" \n"` was written as a block that read back as `"\n"`.
  - A string that starts or ends with Unicode whitespace YAML doesn't count as whitespace (such as U+00A0 or U+2028) is quoted, so biome doesn't trim it.
  - A string with U+FEFF is double-quoted with that character escaped as `\uFEFF`. Before, it was written as it is, which YAML allows only at the start of a stream.

## 0.8.0

### Minor Changes

- 1a82955: Add `foldText`, `searchTerms`, `countOccurrences` and `searchExcerpt` (and the `FoldedText` type) to ledger's root entry: the case- and accent-insensitive folding, query rules and excerpts of adr's search, shared so every ledger-based tool's search matches the same way. adr's search now uses them; its results and messages are unchanged.

## 0.7.1

### Patch Changes

- 80c4b86: `Git.commit` with `mergeTrailers` now asks the installed git whether the message's last paragraph holds trailers (`git interpret-trailers --parse --no-divider`, one call, made only when there are trailers to merge). It no longer follows ledger's copy of git's rules, which git 2.56 changed: git 2.56 doesn't read a line starting with a URL (`https://…`) as a trailer, so on git 2.56 ledger merged its trailers into a paragraph that git then read as having no trailers at all. `Git.commitMessage(o)` returns the exact text `Git.commit` sends, and `commitWithRecovery` saves that text. 0.7.0 was never published (its release failed on git 2.56), so 0.7.1 is the first release with 0.7.0's changes.
  
  Changed behaviour:
  
  - The user's `trailer.separators`, `trailer.<key>.key` and `core.commentChar` config now count when deciding, as they do when git reads the commit.
  - A last paragraph whose only trailer-like lines are `(cherry picked from commit …)` lines gets the trailers in their own paragraph. git reads the same trailers as before.
  - `commitMessageText(message, trailers, { merge })` only formats: `merge` appends to the last paragraph. Its `mergeTrailers` option is gone.
  - When git can't run `interpret-trailers`, the write fails with that `GitError` before anything is committed.

## 0.7.0

### Minor Changes

- 4cc56e1: Sources are read from a local cache unless verify is asked to fetch them. `readSources(git, sources, { fetch: "cache" | "network" })` never touches the network in cache mode, where a source that isn't cached reads as `null`, and in network mode fetches each source and throws `SourceFetchError` (exit 2) when a fetch fails, even with an older pin cached. Statuses record the resolved `commit` and whether it was `fetched`; `verifyCommand` gains `--fetch-sources` and reports the statuses in the `sources` field of `ledger-findings/v1`, and `sourceFindings` gives one `sources/not-fetched` warning per referenced source that isn't cached. `sourcesCommand` is the shared `<tool> sources fetch [<name>]`, and `sourcesOfKinds` picks the entries of the kinds a tool reads. `DEFAULT_HOOK_COMMANDS["pre-push"]` passes `--fetch-sources`.
  
  `verifyLog({ widenOn })` checks every subject in `staged` mode when the staged changes touch one of a tool's inputs outside the log (`touchedInputs`). A kind's `scope.requireMatchIn` (default `activeIn`) names the states whose scope globs must match tracked files. `renderCommitMessage` takes a `slot` (`before`, `after`, `quote`) and returns `note`, the shortened-title note naming the 72-character limit of the description; `joinActions` and `eventTrailers` build batch subjects and one trailer pair per subject and event type. The index-copy helpers (`holdsText`, `headBytes`, `headTree`, `writeIndexCopy`, `withoutPaths`, `firstLine`) move here from adr, and `ProjectContext.options` passes kind options to projections.
  
  Changed behaviour: a `[[sources]] ref` that starts with `-` or `+`, or holds `:`, a glob or a revision suffix, is a `ConfigError`.

## 0.6.0

### Minor Changes

- ea9e696: Add the `@nikovirtala/ledger/mcp` entry: `serveMcp` serves a tool's library functions as an MCP server over stdio, with JSON Schema input validation, the tool's JSON document as `structuredContent`, state headers before any body, `ark-error/v1` error results, one request at a time, and agent attribution from the MCP client's name (`mcpAttribution`, `mcpAgentName`). Also add `replaceFile` (replace a file only if it still holds the expected bytes), `FileChangedError` (code `file-changed`) and `replaceSections` (replace template sections in place, keeping every other line).
  
  Changed behaviour:
  - `@modelcontextprotocol/sdk` 1.32.2 is a new dependency (about 92 packages, 25 MB installed). Only the `mcp` entry loads it.
  - `LedgerErrorCode` gains `"file-changed"`; an exhaustive `switch` over it needs the new case.

## 0.5.0

### Minor Changes

- 9b2989b: Add the Index layer: generated, committed Markdown indexes (`renderIndex`, `escapeMarkdown`,
  `INDEX_FORMAT`), their numbers line (`parseIndexNumbers`, `readIndexNumbers`), the freshness check
  (`indexCheck`: `index/missing`, `index/stale`, `index/unchecked`) and `writeIndexFile`. Add
  `projectNumbering`, which numbers a tree as its commit will be numbered on main (main's numbers
  first, also on a branch that merged main), with `compareNumberingKeys`, a `not` option for
  `firstParentAdditions`, and a `fallback` for `numberLog` in shallow clones (`reason: "index"`).
  
  Add checks over code for kinds with `scope`: `scopeGlobCheck`, `anchorCheck`, and the
  `governedChanges` and `narrowedScopes` helpers, reading the repository through the new
  `CheckContext.repo` (`RepoContext`), which `verifyLog` sets. Add `Git.trackedPaths`,
  `Git.changedPaths` and an `ifExists` option for `Git.appendTrailers`; `commitWithRecovery`,
  `saveCommitRecovery` and `CommitFailedError` (`commit-failed`), which save a failed commit's
  message and give the command that finishes it, with notes that `runCli` prints as warnings and
  puts in `ark-error/v1`; `assertNoHookConflicts` and `HookConflictError` (`hook-conflict`);
  `resolveVerifyBase` in the `cli` entry; and `danglingAnchor` in the `testing` entry.
  
  ### Changed behaviour
  
  - `DEFAULT_HOOK_COMMANDS` includes `pre-push: verify --base @{upstream} --ref HEAD`, so
    `installHooks(git, { tool })` without `commands` also writes a `pre-push` shim. Pass `commands`
    to keep the previous set.
  - `verifyCommand` with an upstream base (`@{upstream}`, `@{u}`) that doesn't resolve now verifies
    against `origin`'s default branch, or the whole log without one, with a note, instead of
    exiting 2.
  - `Git.appendTrailers` always adds missing trailers at the end, whatever the user's
    `trailer.ifmissing` and `trailer.where` config.
  - `HookInstallResult.conflicts` entries have an `argv` field: the tool's command for that hook.

## 0.4.0

### Minor Changes

- a28dbe8: Add the Scope layer: a Node-independent glob dialect that matches dot-files (`parseGlob`,
  `globMatcher`, `escapeGlob`), whole-set events with latest-wins folding and the
  `--set`/`--add`/`--remove` helper (`setEventType`, `latestSet`, `applySetOp`), comment-anchor
  scanning with a per-kind `scope.keyword` (resolved as `kind.anchorKeyword`; `scanAnchors`,
  `anchorsInLine`), rename following (`stagedRenames`, `followRenames`) and the path-to-subjects
  lookup (`scopeLookup`, `scopedSubjects`). Add commit messages from a one-line Conventional Commits
  template that keeps the description within 72 characters (`readCommitTemplate`,
  `parseCommitTemplate`, `renderCommitMessage`, `checkCommitMessage`, `wrapParagraph`,
  `commitMessageText` and the `mergeTrailers` option of `Git.commit`), attribution with notes
  (`resolveAttribution`, `parseOnBehalfOf`), `Git.committerIdentity()`, and in the `cli` entry
  `COMMIT_OPTIONS`, `commitChoice` and the `confirm` prompt.
  
  ### Changed behaviour
  
  - `slugify` drops apostrophes instead of turning them into dashes: "Keep ark's tools" now gives
    `keep-arks-tools`, not `keep-ark-s-tools`. Existing files keep their names, because tools find
    bodies by id.
  - `resolveActor` reads `ARK_ON_BEHALF_OF`: with `ARK_AGENT` set, the agent acts on behalf of that
    address and no git identity is read; an address that isn't an email is a `ConfigError`. Without
    `ARK_ON_BEHALF_OF` it still uses the git identity's email.
  - `defineKind` throws `KindDefinitionError` for an invalid `scope.keyword` and for a `scope.event`
    whose data has no `set` array; a definition with such a `scope.event` was accepted before and is
    now refused.

## 0.3.0

### Minor Changes

- b241ce5: Add the domain-free half of a kind: `defineKind` with the state machine as data, the fold engine (`foldLog`, `projectLog`), numbering on first-parent main (`numberLog`), fold-aware verify checks (transitions, invariants, relations, template lint), atomic log writes (`writeEvents`, `writeNewFile`, `overlayTree`), surfaces (`openToolLog`, `resolveActor`, `resolveSubjectInput`, `renderStateHeader`), the `@nikovirtala/ledger/cli` entry (`runCli`, `verifyCommand`), and testing generators (`exampleMachineKind`, `arbLegalHistory`, `arbSemanticTamper`). Plain `KindSchema` kinds keep their step 2 checks.
  
  Behaviour change: `Git.commit` now writes `trailers` as a literal final paragraph of the message instead of passing them to `git commit --trailer`, so repeated keys and their order survive any `trailer.*` config. Don't put a trailer block of your own in `message`.

## 0.2.0

### Minor Changes

- 51f134c: Add the mechanical core: git access, subject and event identity, the `ledger/v1` envelope and its JSON Schema, log snapshots, mechanical verify checks with text, JSON and GitHub output, `[[sources]]`, section-schema templates, the shared git hook shim, and the `@nikovirtala/ledger/testing` harness. The API is internal and unstable until 1.0.

## 0.1.0

### Minor Changes

- 34e5d6e: First release: the `ENVELOPE_VERSION` constant and an empty `@nikovirtala/ledger/testing` entry. Published to prove the release pipeline; the API is internal and unstable.
