/**
 * Test harness for ledger-based kinds (`@nikovirtala/ledger/testing`).
 *
 * The error classes are re-exported so users of this entry share the root entry's classes.
 */
export { InvalidArgumentError, LedgerError } from "../errors.js";
export { danglingAnchor } from "./anchors.js";
export {
  arbActor,
  arbAt,
  arbEnvelope,
  arbEventFileName,
  arbEventType,
  arbSlug,
  arbSubjectId,
  arbUlid,
  arbUnknownFields,
  arbYamlTrickyString,
} from "./arbitraries.js";
export { exampleKind, exampleLayout } from "./example-kind.js";
export {
  exampleMachineKind,
  type WidgetState,
  type WidgetView,
} from "./example-machine-kind.js";
export {
  type ForkAndMergeOptions,
  type ForkAndMergeResult,
  forkAndMerge,
} from "./fork-and-merge.js";
export {
  type HookRun,
  installToolStubs,
  repoFiles,
  runHook,
  type ToolStubs,
} from "./harness-conformance.js";
export {
  arbLegalHistory,
  type DataArbs,
  finalHistoryContext,
  type HistoryContext,
  type LegalHistory,
  TEST_HUMAN,
} from "./history.js";
export { legacyInstallHooks } from "./legacy-hooks-0-12.js";
export {
  type LocalRegistry,
  localRegistry,
  packPackage,
  type RegistryPackage,
} from "./local-registry.js";
export {
  arbEventSequence,
  arbLogFixture,
  type LogFixture,
  type LogFixtureSubjectInput,
  logFixtureFiles,
} from "./log-fixture.js";
export { filesFromDisk, relationSchemaProblems, treeFromDisk } from "./relation-schema.js";
export {
  applySemanticTamper,
  arbSemanticTamper,
  type SemanticTamper,
  semanticExpectedRules,
} from "./semantic-tamper.js";
export {
  changedPaths,
  type FileState,
  gitOut,
  type InstallRun,
  runInstall,
  SETUP_FIXTURES,
  type SetupFixture,
  snapshotTree,
} from "./setup-fixtures.js";
export {
  applyTamper,
  arbAppend,
  arbTamper,
  expectedRules,
  type TamperMutation,
} from "./tamper.js";
export { createTempRepo, type TempRepo, type TempRepoOptions } from "./temp-repo.js";
