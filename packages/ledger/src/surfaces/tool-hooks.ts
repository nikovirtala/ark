import { relative, sep } from "node:path";
import type { Git, Trailer } from "../git/git.js";
import {
  assertNoHookConflicts,
  type HookInstallResult,
  installHooks,
  uninstallHooks,
} from "../hooks/install.js";
import {
  installMergeDriver,
  type MergeDriverResult,
  uninstallMergeDriver,
} from "../hooks/merge-driver.js";
import { hookRegistrations, type ToolHookRegistration } from "../hooks/registrations.js";
import { HOOK_NAMES, type HookName } from "../hooks/shim.js";
import { type HookManager, hookSnippet } from "../hooks/snippets.js";
import { toolPin } from "./ark-setup.js";
import { commitsIndex, type ToolLog } from "./tool-log.js";

/** `<tool> hooks … --json`, such as `adr-hooks/v1`; `hooks run` prints `ledger-findings/v1`. */
export interface ToolHooksJson<F extends string = string> {
  readonly format: F;
  readonly action: "install" | "uninstall" | "print" | "trailers";
  /** Repo-relative shim paths written or removed. */
  readonly written: readonly string[];
  readonly unchanged: readonly string[];
  readonly registrations: readonly ToolHookRegistration[];
  /**
   * `install` and `uninstall`, for a log with `[log] index = "committed"`: what happened to the
   * clone's merge driver for `index.md`; `null` for a log without a committed index.
   */
  readonly mergeDriver: MergeDriverResult | null;
  /** `print` only. */
  readonly snippet: string | null;
  /** `trailers` only: the trailers added, in order. */
  readonly trailers: readonly (readonly [string, string])[];
}

/** Which tool's hooks: its name and its JSON `format`. */
export interface ToolHooksSpec<F extends string = string> {
  readonly tool: string;
  readonly format: F;
}

/**
 * A tool's command per hook (design 2b D4), after `<tool>`. `--root <root>` comes first only when
 * the root can't be found without it: no `<repo>/<tool>.toml` names it and it isn't the kind's
 * default root. So the hooks see the same config as a plain `<tool>` run, and never print the
 * root-override note.
 */
export function toolHookCommands(
  log: ToolLog,
  tool: string,
): Partial<Record<HookName, readonly string[]>> {
  const r = toolRootArgs(log, tool);
  return {
    "pre-commit": [...r, "hooks", "run", "pre-commit"],
    "commit-msg": [...r, "hooks", "trailers", "{args}"],
    "pre-push": [...r, "verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
    "post-merge": [...r, "list", "--since", "ORIG_HEAD"],
  };
}

/**
 * The tool's own argv prefix for a command that must find its log: `--root <root>` when nothing
 * else names the root, as in `toolHookCommands`.
 */
export function toolRootArgs(log: ToolLog, tool: string): readonly string[] {
  return log.configPath === `${tool}.toml` || log.layout.root === log.kind.def.defaultRoot
    ? []
    : ["--root", log.layout.root];
}

/** A shim path as the user sees it: repo-relative, with `/`. */
function shown(git: Git, path: string): string {
  return relative(git.root ?? git.gitDir, path)
    .split(sep)
    .join("/");
}

/** The shims in hook order, as the text output lists them. */
function inHookOrder(git: Git, paths: readonly string[]): string[] {
  const rank = (p: string) => HOOK_NAMES.findIndex((h) => p.endsWith(`/${h}`));
  return paths.map((p) => shown(git, p)).sort((a, b) => rank(a) - rank(b));
}

/**
 * The `<tool> hooks … --json` document of `action`: the shims `r` wrote and left unchanged (none
 * without `r`), the tool's registrations (`toolHookCommands`), and `extra`'s snippet and trailers.
 */
export function toolHooksResult<F extends string>(
  log: ToolLog,
  spec: ToolHooksSpec<F>,
  action: ToolHooksJson["action"],
  r: HookInstallResult | null,
  extra: {
    readonly snippet?: string;
    readonly trailers?: readonly Trailer[];
    readonly mergeDriver?: MergeDriverResult | null;
  } = {},
): ToolHooksJson<F> {
  return {
    format: spec.format,
    action,
    written: r === null ? [] : inHookOrder(log.git, r.written),
    unchanged: r === null ? [] : inHookOrder(log.git, r.unchanged),
    registrations: hookRegistrations(toolHookCommands(log, spec.tool)),
    mergeDriver: extra.mergeDriver ?? null,
    snippet: extra.snippet ?? null,
    trailers: extra.trailers ?? [],
  };
}

/**
 * Registers the tool's commands in ledger's shims, one per hook and shared with other ark tools
 * (design 2b D4). With `core.hooksPath` set or a foreign hook file present, it writes the rest and
 * then throws `HookConflictError` (exit 2), naming each conflict and the `print` command. A log
 * with `[log] index = "committed"` also gets its merge driver for `index.md` in the clone's config
 * (`installMergeDriver`), whatever the hooks' conflicts; one that ark didn't write is left, with a
 * note. With `o.version`, the version of the running tool, the shims and the driver also run the
 * tool through `npx` at the version the repository pins (`toolPin`) when it is neither in
 * `node_modules/.bin` nor on the PATH.
 */
export async function installToolHooks<F extends string>(
  log: ToolLog,
  spec: ToolHooksSpec<F>,
  o: { readonly version?: string } = {},
): Promise<ToolHooksJson<F> & { readonly notes?: readonly string[] }> {
  const pin = o.version === undefined ? null : await toolPin(log, spec.tool, o.version);
  const version = pin === null ? {} : { version: pin };
  const driver = commitsIndex(log)
    ? await installMergeDriver(log.git, {
        tool: spec.tool,
        argv: toolRootArgs(log, spec.tool),
        ...version,
      })
    : null;
  const r = await installHooks(log.git, {
    tool: spec.tool,
    commands: toolHookCommands(log, spec.tool),
    ...version,
  });
  assertNoHookConflicts(r, { tool: spec.tool });
  return {
    ...toolHooksResult(log, spec, "install", r, { mergeDriver: driver }),
    ...(driver?.action === "foreign" ? { notes: [foreignDriverNote(spec.tool, driver.name)] } : {}),
  };
}

/** The note for a merge driver of ark's name that ark didn't write. */
export const foreignDriverNote = (tool: string, name: string): string =>
  `merge driver ${name} is set in this clone's git config and wasn't written by ${tool}; left it alone, so ${tool}'s index.md conflicts as before (remove merge.${name}.* and run ${tool} hooks install to use ark's)`;

/** Removes the tool from every shim; a shim left with no tool is deleted. */
export async function uninstallToolHooks<F extends string>(
  log: ToolLog,
  spec: ToolHooksSpec<F>,
): Promise<ToolHooksJson<F>> {
  const hooks = await uninstallHooks(log.git, { tool: spec.tool });
  const driver = commitsIndex(log)
    ? await uninstallMergeDriver(log.git, { tool: spec.tool })
    : null;
  return toolHooksResult(log, spec, "uninstall", hooks, { mergeDriver: driver });
}

/** The config to paste into a hook manager instead of installing shims. */
export function printToolHooks<F extends string>(
  log: ToolLog,
  spec: ToolHooksSpec<F>,
  manager: HookManager,
): ToolHooksJson<F> {
  const regs = hookRegistrations(toolHookCommands(log, spec.tool)).map((r) => ({
    tool: spec.tool,
    ...r,
  }));
  return toolHooksResult(log, spec, "print", null, { snippet: hookSnippet(manager, regs) });
}
