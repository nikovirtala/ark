import type { AnyKind } from "@nikovirtala/ledger";
import type { McpTool } from "@nikovirtala/ledger/mcp";
import { forVerb } from "./for.js";
import { linkVerb } from "./link.js";
import { listVerb } from "./list.js";
import { searchVerb } from "./search.js";
import { showVerb } from "./show.js";
import { templatesVerb } from "./templates.js";
import type { CliCommand, SharedMcpOptions, SharedVerb } from "./types.js";
import { unlinkVerb } from "./unlink.js";

export type { CliCommand, SharedMcpOptions, SharedVerb, SharedVerbName } from "./types.js";
export { SHARED_VERB_NAMES } from "./types.js";

/**
 * The shared verbs, which take a record of any kind (ARK-7): one entry each, in the order `--help`
 * lists them. The CLI (`cli/dispatch.ts`) and the server read this table and name no verb.
 * An entry is hidden until its task sets `visible`.
 */
export const SHARED_VERBS: readonly SharedVerb[] = [
  showVerb,
  listVerb,
  searchVerb,
  forVerb,
  templatesVerb,
  linkVerb,
  unlinkVerb,
];

/** The commands of the verbs whose CLI is visible, in the table's order. */
export function sharedCliCommands(): readonly CliCommand[] {
  return SHARED_VERBS.filter((v) => v.cli.visible).map((v) => v.cli);
}

/**
 * The tools of the verbs whose tool is visible, built for one connection; none until ?148. With
 * `kinds`, the kinds the repository has, a tool that says it is `available` for none of them is
 * left out (`ark_unlink` for a repository with only adr).
 */
export function sharedMcpTools(
  o: SharedMcpOptions,
  kinds?: readonly AnyKind[],
): readonly McpTool[] {
  return SHARED_VERBS.filter(
    (v) => v.mcp.visible && (kinds === undefined || v.mcp.available?.(kinds) !== false),
  ).map((v) => v.mcp.build(o));
}
