export {
  type BodyPolicy,
  type CompiledKind,
  compileKind,
  type EventTypeSchema,
  type KindSchema,
  type ValidationResult,
} from "./envelope/kind.js";
export { envelopeSchema } from "./envelope/schema.js";
export {
  type Actor,
  ENVELOPE_KEYS,
  type EventEnvelope,
  type JsonSchema,
  unknownFields,
} from "./envelope/types.js";
export { ENVELOPE_VERSION, type EnvelopeVersion } from "./envelope/version.js";
export {
  canonicalEvent,
  MAX_EVENT_BYTES,
  type ParseResult,
  parseEventYaml,
  serializeEvent,
} from "./envelope/yaml.js";
export {
  CommitFailedError,
  type CommitRecovery,
  ConfigError,
  EventExistsError,
  FileChangedError,
  FileExistsError,
  GitError,
  GitNotFoundError,
  GitVersionError,
  HookConflictError,
  type HookConflictResult,
  HookShimError,
  InvalidArgumentError,
  type JsonValue,
  KindDefinitionError,
  LedgerError,
  type LedgerErrorCode,
  NotARepositoryError,
  RefNotFoundError,
  SourceFetchError,
  UsageError,
  VerifyUsageError,
} from "./errors.js";
export {
  exitCode,
  type Finding,
  type FindingsSummary,
  finding,
  type Severity,
  sortFindings,
  summarize,
} from "./findings/finding.js";
export {
  type FindingsReport,
  findingsReport,
  formatGithub,
  formatJson,
  formatText,
} from "./findings/format.js";
export { compareEvents, foldLog, foldSubject, sortInLogOrder } from "./fold/fold.js";
export {
  assignNumbers,
  compareNumberingKeys,
  NO_INDEX_NUMBERING,
  NO_NUMBERING,
  type Numbering,
  numberLog,
  PENDING_COMMIT,
  projectNumbering,
  resolveMainRef,
} from "./fold/numbering.js";
export { kindFindings, type Projection, projectLog } from "./fold/project.js";
export {
  commitMessageText,
  GIT_ENV_ISOLATION,
  GIT_LOCATING_ENV,
  Git,
  type GitOptions,
  type RunOptions,
  type RunResult,
  type Trailer,
} from "./git/git.js";
export {
  type CommitInfo,
  firstParentAdditions,
  firstParentHistory,
  parseTrailerBlock,
} from "./git/history.js";
export { invalidateGitOperation, withGitOperation } from "./git/operation.js";
export {
  indexReader,
  MemoryTree,
  overlayTree,
  refReader,
  type TreeEntry,
  type TreeReader,
  worktreeReader,
} from "./git/tree.js";
export {
  assertNoHookConflicts,
  type HookInstallResult,
  installHooks,
  readHookRegistry,
  uninstallHooks,
} from "./hooks/install.js";
export {
  installMergeDriver,
  type MergeDriverOptions,
  type MergeDriverResult,
  type MergeDriverState,
  type MergeDriverStatus,
  mergeDriverAttributeLine,
  mergeDriverCommand,
  mergeDriverName,
  mergeDriverState,
  uninstallMergeDriver,
} from "./hooks/merge-driver.js";
export { hookRegistrations, type ToolHookRegistration } from "./hooks/registrations.js";
export {
  ARK_TOOL,
  DEFAULT_HOOK_COMMANDS,
  type HookName,
  type HookRegistration,
  parseShim,
  renderShim,
  runLinesVersions,
} from "./hooks/shim.js";
export { type HookManager, hookSnippet } from "./hooks/snippets.js";
export { CROCKFORD, decodeCrockford, encodeCrockford } from "./identity/crockford.js";
export {
  bodyFileName,
  type EventFileName,
  eventFileName,
  formatEventFileName,
  isEventType,
  parseBodyFileName,
  parseEventFileName,
  slugify,
} from "./identity/files.js";
export { bodySha256, findDuplicates } from "./identity/hash.js";
export { isSubjectId, newSubjectId } from "./identity/ids.js";
export {
  classifyPath,
  eventDir,
  eventPath,
  type LogLayout,
  normalizeLayout,
  type PathClass,
} from "./identity/layout.js";
export { atToStamp, formatAt, isAt } from "./identity/time.js";
export {
  createUlidFactory,
  isUlid,
  type UlidFactoryOptions,
  ulid,
  ulidTime,
} from "./identity/ulid.js";
export { defineKind, eventType, isKind } from "./kind/define.js";
export {
  numberRefForm,
  type RefContext,
  type RefFailure,
  type RefForm,
  type RefFormCategory,
  type RefNumbers,
  type RefRecord,
  type RefResolution,
  type RefTarget,
  refContextOf,
  refFormsProblem,
  shellQuote,
} from "./kind/refs.js";
export {
  declareRelations,
  type LinkEventDef,
  type LinkRead,
  type RecordSummary,
  type RelationDeclaration,
  type RelationDef,
  writableRelations,
} from "./kind/relations.js";
export type {
  AnyKind,
  AppliedEvent,
  DataOf,
  DataOfType,
  EventDefs,
  EventDefsOf,
  EventTypeDef,
  EventTypesOf,
  FoldEvent,
  FoldedLog,
  FoldedLogOf,
  FoldedSubject,
  FoldedSubjectOf,
  Kind,
  KindDef,
  KindFinding,
  OptionsOf,
  ProjectContext,
  StateMachine,
  StateOf,
  StatesOf,
  ViewOf,
} from "./kind/types.js";
export {
  type LoadedEvent,
  type LoadedSubject,
  type LogSnapshot,
  loadLog,
} from "./log/snapshot.js";
export {
  nextEventIdentity,
  replaceFile,
  writeEvent,
  writeEvents,
  writeNewFile,
} from "./log/write.js";
export {
  escapeMarkdown,
  firstLine,
  headBytes,
  headTree,
  holdsText,
  INDEX_FORMAT,
  type IndexSpec,
  indexCheck,
  indexNumbering,
  indexPath,
  type LogIndexInput,
  parseIndexNumbers,
  readIndexNumbers,
  renderIndex,
  renderLogIndex,
  unstagedIndexText,
  unstagedLogFiles,
  withoutPaths,
  writeIndexCopy,
  writeIndexFile,
} from "./log-index/index.js";
export { currentLinks, type Link } from "./relations/links.js";
export {
  type ForeignRecord,
  type KindLog,
  type LinkEnd,
  type LinkProblem,
  type LinkTarget,
  type RecordRef,
  type RelationGraph,
  type RelationInput,
  type RelationSource,
  type ResolvedLink,
  resolveRelations,
  type StandIn,
} from "./relations/resolve.js";
export { type Anchor, anchorsInLine, scanAnchors } from "./scope/anchors.js";
export {
  anchorCheck,
  type GovernedChange,
  governedChanges,
  type NarrowedScope,
  narrowedScopes,
  scopeGlobCheck,
} from "./scope/checks.js";
export {
  escapeGlob,
  type Glob,
  type GlobProblem,
  globMatcher,
  MAX_GLOB_LENGTH,
  parseGlob,
} from "./scope/glob.js";
export {
  type ScopeMatch,
  type ScopeVia,
  scopedSubjects,
  scopeLookup,
} from "./scope/lookup.js";
export {
  lookupPaths,
  type PathLookup,
  type UnresolvedAnchor,
} from "./scope/paths.js";
export {
  type FollowResult,
  followRenames,
  type Rename,
  stagedRenames,
} from "./scope/renames.js";
export {
  applySetOp,
  latestSet,
  type SetOp,
  type SetOpResult,
  setEventType,
} from "./scope/set.js";
export {
  checkReference,
  type Qualified,
  type ReferenceCheck,
  type SourceEntry,
} from "./sources/check-reference.js";
export {
  isSourceName,
  MAX_CONFIG_BYTES,
  parseToolConfig,
  readToolConfig,
  SOURCE_NAME,
  type SourceConfig,
  type ToolConfig,
} from "./sources/config.js";
export { type FetchedSource, fetchSource } from "./sources/fetch.js";
export type { ForeignSubject } from "./sources/foreign-subject.js";
export {
  formatQualifiedId,
  parseQualifiedId,
  type QualifiedId,
} from "./sources/qualified-id.js";
export {
  readSources,
  type SourceRead,
  type SourceStatus,
  sourceFindings,
  sourcesOfKinds,
} from "./sources/read.js";
export {
  type LogRef,
  type Resolution,
  resolveQualifiedId,
  sourceLogRef,
} from "./sources/resolve.js";
export {
  type Attribution,
  isUnexpandedPlaceholder,
  PLACEHOLDER_NOTE,
  parseOnBehalfOf,
  resolveActor,
  resolveAttribution,
} from "./surfaces/actor.js";
export {
  type AfterStage,
  type AppliedPlan,
  type ApplyPlanOptions,
  applyPlan,
  type CommitScope,
  type ComposeInput,
  type IndexRender,
  unstagedIndexNote,
  WRITE_RERUN,
  type WritePlan,
} from "./surfaces/apply-plan.js";
export {
  ARK_PACKAGE,
  type ArkHooksJson,
  type ArkHooksLog,
  arkHookCommands,
  arkPin,
  installArkHooks,
  printArkHooks,
  uninstallArkHooks,
} from "./surfaces/ark-hooks.js";
export {
  ARK_TOOLS,
  type ArkTool,
  arkDefaultLogs,
  arkLogs,
  arkServers,
  arkSetup,
  arkShared,
  claudeDenyRules,
  defaultPrepare,
  type SetupPins,
  toolPin,
  toolSetup,
} from "./surfaces/ark-setup.js";
export {
  type CommitName,
  type CommitSlot,
  type CommitTemplate,
  checkCommitMessage,
  type EventRef,
  eventTrailers,
  joinActions,
  MAX_DESCRIPTION,
  MIN_TITLE_ROOM,
  parseCommitTemplate,
  type RenderedCommit,
  readCommitTemplate,
  renderCommitMessage,
  stagedEventRefs,
  wrapParagraph,
} from "./surfaces/commit-message.js";
export {
  type CommitInput,
  commitWithRecovery,
  saveCommitRecovery,
} from "./surfaces/commit-recovery.js";
export {
  type DoctorResult,
  type DoctorSpec,
  type EnvReport,
  type Gap,
  type GapKind,
  type RunDoctorOptions,
  runDoctor,
} from "./surfaces/doctor.js";
export {
  type ConfiguredHook,
  type ConfiguredMcpServer,
  FIXTURE_SESSION,
  globMatches,
  type HarnessRuntime,
  type HookInvocation,
  type HookKind,
  type HookResult,
  type HookScenario,
  type RepoFiles,
} from "./surfaces/harness-runtime.js";
export { HARNESS_RUNTIMES } from "./surfaces/harness-runtimes.js";
export { renderStateHeader, type StateHeader } from "./surfaces/header.js";
export {
  type FollowRenames,
  type PreCommitHookOptions,
  type PreCommitHookResult,
  readCommitMessage,
  runPreCommitHook,
  stagedEventTrailers,
} from "./surfaces/hook-steps.js";
export {
  type ChangedSince,
  changedSince,
  eventsInFoldOrder,
  type KindLogRead,
  type NumberingJson,
  numberingJson,
  numberToolLog,
  readKindLog,
  unavailableReason,
} from "./surfaces/log-read.js";
export {
  type ApplySetupOptions,
  applySetup,
  type LinesOwnership,
  type MergeOwnership,
  type PieceOutcome,
  type PieceState,
  pieceStates,
  SETUP_LOCK,
  type SetupPiece,
  type SetupResult,
  type WholeOwnership,
} from "./surfaces/setup.js";
export {
  allSkillFileDirs,
  claudeRuntime,
  detectHarnesses,
  HARNESSES,
  type Harness,
  type HarnessShared,
  loadsServedSkills,
  type McpServerEntry,
  mcpStdioServer,
  retiredSkillCopies,
  servedSkillHarnesses,
  servedSkillUri,
  skillFileDirs,
  skillFileHarnesses,
} from "./surfaces/setup-claude.js";
export { readSetupConfig, type SetupConfig } from "./surfaces/setup-config.js";
export {
  beforeEditScript,
  type ContextFormat,
  EXTRACT_EDITED_PATH_JS,
  emitContextJs,
  type HookLog,
  protectedPatterns,
  protectLogsScript,
  sessionStartScript,
} from "./surfaces/setup-hook-scripts.js";
export { kiroRuntime } from "./surfaces/setup-kiro.js";
export { isShippedSkill, setupSkillOption } from "./surfaces/skill-copies.js";
export {
  readSourceLog,
  readSourceSubjects,
  type SourceLogRead,
  type SourceSubjects,
} from "./surfaces/source-read.js";
export { resolveSubjectInput, type SubjectInput } from "./surfaces/subject-input.js";
export {
  countOccurrences,
  type FoldedText,
  foldText,
  searchExcerpt,
  searchTerms,
} from "./surfaces/text-search.js";
export {
  installToolHooks,
  printToolHooks,
  type ToolHooksJson,
  type ToolHooksSpec,
  toolHookCommands,
  toolHooksResult,
  toolRootArgs,
  uninstallToolHooks,
} from "./surfaces/tool-hooks.js";
export {
  type IndexRun,
  indexAfterHint,
  indexBeforeHint,
  indexRerunHint,
  type LogIndexCheckOptions,
  type LogIndexJson,
  type LogIndexRender,
  type LogIndexRunOptions,
  logIndexCheck,
  runLogIndex,
  type ToolWriteOptions,
} from "./surfaces/tool-index.js";
export {
  type IndexMergeArgs,
  type IndexMergeRun,
  runLogIndexMerge,
} from "./surfaces/tool-index-merge.js";
export {
  initToolLog,
  namesSkill,
  setupPieces,
  type ToolInitOptions,
  type ToolInitResult,
  type ToolInitSpec,
  type ToolSetup,
} from "./surfaces/tool-init.js";
export {
  commitsIndex,
  type NumberingKeys,
  openToolLog,
  parseNumberingKeys,
  parseSharedKeys,
  type SharedKeyOptions,
  type SharedKeys,
  type ToolConfigReader,
  type ToolLog,
  type ToolLogOptions,
  toolConfigReader,
} from "./surfaces/tool-log.js";
export {
  checkCommitIdentity,
  checkWorkTree,
  type DraftFile,
  type DriverPlan,
  type EditorStepOptions,
  editorStep,
  type PlanContext,
  type PlanDeps,
  type PlanRefusal,
  planContext,
  type RunWriteOptions,
  readIfPresent,
  runWrite,
  sameBytes,
  viewsAfter,
  type WriteOutcome,
  type WriteViews,
} from "./surfaces/write-driver.js";
export {
  checkReason,
  checkText,
  chooseTemplate,
  eventFiles,
  eventPairs,
  findingKey,
  followRenamesChanges,
  MAX_TEXT_BYTES,
  newEvent,
  type PlanRead,
  precheck,
  refusal,
  type StagedRenames,
  subjectView,
  unmatchedGlobs,
} from "./surfaces/write-plan.js";
export { findTemplateVersion, loadTemplates } from "./templates/history.js";
export { lintDocument, lintTemplate } from "./templates/lint.js";
export { type ListedTemplate, listKindTemplates } from "./templates/list.js";
export {
  MAX_TEMPLATE_BYTES,
  parseTemplate,
  type SectionSpec,
  type Template,
  type TemplateParse,
} from "./templates/parse.js";
export {
  type EmptyOptional,
  extractSections,
  normalizeSection,
  renderTemplate,
  replaceSections,
} from "./templates/render.js";
export {
  gitTemplates,
  historyTemplates,
  type TemplateLookup,
  type TemplateSource,
  type TemplateSourceFactory,
  treeTemplates,
} from "./templates/source.js";
export {
  appendOnly,
  bodyPolicy,
  type Check,
  type CheckContext,
  duplicates,
  loadFindings,
  mechanicalChecks,
  type RepoContext,
} from "./verify/checks.js";
export { type Change, diffTrees } from "./verify/diff.js";
export { foldChecks, invariantsCheck, relateCheck, transitions } from "./verify/fold-checks.js";
export { templateCheck, templateHistoryRef } from "./verify/template-check.js";
export { touchedInputs, type VerifyMode, verifyLog, verifySnapshots } from "./verify/verify.js";
