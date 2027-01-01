import { relative, sep } from "node:path";
import type { Git } from "../git/git.js";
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
import {
  ARK_TOOL,
  EXACT_VERSION,
  HOOK_NAMES,
  type HookName,
  type HookRegistration,
} from "../hooks/shim.js";
import { type HookManager, hookSnippet } from "../hooks/snippets.js";
import { pinInMcpConfig } from "./ark-setup.js";
import { readSetupConfig } from "./setup-config.js";
import { foreignDriverNote, toolRootArgs } from "./tool-hooks.js";
import { commitsIndex, type ToolLog } from "./tool-log.js";

/** The npm package of the one tool the hooks register. */
export const ARK_PACKAGE = "@nikovirtala/ark";

/** What `ark hooks install | uninstall | print` print with `--json`. */
export interface ArkHooksJson {
  readonly format: "ark-hooks/v1";
  readonly action: "install" | "uninstall" | "print";
  /** Repo-relative shim paths written or removed. */
  readonly written: readonly string[];
  readonly unchanged: readonly string[];
  readonly registrations: readonly ToolHookRegistration[];
  /** `install` and `uninstall`: what happened to the merge driver of each log with a committed index. */
  readonly mergeDrivers: readonly MergeDriverResult[];
  /** `print` only. */
  readonly snippet: string | null;
}

/** A log the hooks act on: its kind's name (`<name>-index` is its merge driver) and the open log. */
export interface ArkHooksLog {
  readonly name: string;
  readonly log: ToolLog;
}

/**
 * ark's command per hook (ARK-41): one registration for every log, so no `--root` prefix. The
 * commands act on every log the repository has, found by their config files or default roots.
 */
export function arkHookCommands(): Partial<Record<HookName, readonly string[]>> {
  return {
    "pre-commit": ["hooks", "run", "pre-commit"],
    "commit-msg": ["hooks", "trailers", "{args}"],
    "pre-push": ["verify", "--base", "@{upstream}", "--ref", "HEAD", "--fetch-sources"],
    "post-merge": ["list", "--since", "ORIG_HEAD"],
  };
}

/**
 * The exact version of `@nikovirtala/ark` that the repository pins, which the git hooks and merge
 * drivers run through `npx` when `ark` isn't in `node_modules/.bin`: `[setup.pins] ark` in the
 * first log's config that has one, else the version an `ark` entry of `.mcp.json` or
 * `.kiro/settings/mcp.json` pins, else `running`, the version of the `ark` that asks (`null` when
 * that isn't an exact version, so nothing is pinned). The same order as `toolPin`.
 */
export async function arkPin(
  logs: readonly ArkHooksLog[],
  running: string,
): Promise<string | null> {
  for (const { log } of logs) {
    const pinned = readSetupConfig(log.config, log.configPath, ARK_TOOL).pins[ARK_TOOL];
    if (pinned !== undefined) return pinned;
  }
  for (const { log } of logs) {
    const inMcp = await pinInMcpConfig(log.tree, { tool: ARK_TOOL, pkg: ARK_PACKAGE });
    if (inMcp !== null && EXACT_VERSION.test(inMcp)) return inMcp;
  }
  return EXACT_VERSION.test(running) ? running : null;
}

/** A shim path as the user sees it: repo-relative, with `/`. */
function shown(git: Git, path: string): string {
  return relative(git.root ?? git.gitDir, path)
    .split(sep)
    .join("/");
}

function inHookOrder(git: Git, paths: readonly string[]): string[] {
  const rank = (p: string) => HOOK_NAMES.findIndex((h) => p.endsWith(`/${h}`));
  return paths.map((p) => shown(git, p)).sort((a, b) => rank(a) - rank(b));
}

function arkHooksDoc(
  git: Git,
  action: ArkHooksJson["action"],
  r: HookInstallResult | null,
  extra: { readonly mergeDrivers?: readonly MergeDriverResult[]; readonly snippet?: string } = {},
): ArkHooksJson {
  return {
    format: "ark-hooks/v1",
    action,
    written: r === null ? [] : inHookOrder(git, r.written),
    unchanged: r === null ? [] : inHookOrder(git, r.unchanged),
    registrations: hookRegistrations(arkHookCommands()),
    mergeDrivers: extra.mergeDrivers ?? [],
    snippet: extra.snippet ?? null,
  };
}

/**
 * The merge driver of one log: `ark <name> [--root …] index --merge`, named `<name>-index`. The
 * kind's own root prefix is there only when `ark` can't find the log without it.
 */
export function arkDriverOptions(l: ArkHooksLog, pin: string | null) {
  return {
    tool: l.name,
    runner: ARK_TOOL,
    argv: toolRootArgs(l.log, l.name),
    ...(pin === null ? {} : { version: pin }),
  };
}

/** What `applyArkHooks` did: the shims, the drivers and the notes, with the conflicts not thrown. */
export interface ArkHooksApplied {
  readonly hooks: HookInstallResult;
  readonly mergeDrivers: readonly MergeDriverResult[];
  readonly notes: readonly string[];
}

/**
 * The writes of {@link installArkHooks}, with the conflicts (`core.hooksPath`, a foreign hook file)
 * returned in `hooks.conflicts` and not thrown, for `doctor --fix-clone`, which reports them as notes.
 */
export async function applyArkHooks(
  git: Git,
  logs: readonly ArkHooksLog[],
  o: { readonly running: string; readonly replace: readonly string[] },
): Promise<ArkHooksApplied> {
  const pin = await arkPin(logs, o.running);
  const mergeDrivers: MergeDriverResult[] = [];
  const notes: string[] = [];
  for (const l of logs) {
    if (!commitsIndex(l.log)) continue;
    const d = await installMergeDriver(git, arkDriverOptions(l, pin));
    mergeDrivers.push(d);
    if (d.action === "foreign") notes.push(foreignDriverNote(ARK_TOOL, d.name));
  }
  const hooks = await installHooks(git, {
    tool: ARK_TOOL,
    commands: arkHookCommands(),
    replace: o.replace,
    ...(pin === null ? {} : { version: pin }),
  });
  return { hooks, mergeDrivers, notes };
}

/**
 * Registers `ark` in ledger's shims for every hook, in place of the registrations of `replace` (the
 * names of the kinds: `adr`, `issues`), and points the merge driver of each log that commits its
 * index at `ark <name> index --merge` (ARK-41, ARK-42). Other tools' registrations stay, and a
 * second install changes nothing. With `core.hooksPath` set or a foreign hook file present it
 * writes the rest and then throws `HookConflictError` (exit 2); a driver that ark didn't write is
 * left, with a note. The shims and the drivers run `ark` from `node_modules/.bin`, else through
 * `npx` at `arkPin`, and never from the PATH (ARK-45). `running` is the version of the `ark` that
 * installs.
 */
export async function installArkHooks(
  git: Git,
  logs: readonly ArkHooksLog[],
  o: { readonly running: string; readonly replace: readonly string[] },
): Promise<ArkHooksJson & { readonly notes: readonly string[] }> {
  const { hooks, mergeDrivers, notes } = await applyArkHooks(git, logs, o);
  assertNoHookConflicts(hooks, { tool: ARK_TOOL });
  return { ...arkHooksDoc(git, "install", hooks, { mergeDrivers }), notes };
}

/**
 * Removes `ark`, and the registrations of `replace` that an older release wrote, from every shim
 * (a shim left with no tool is deleted), and the merge driver of each log that commits its index,
 * unless ark didn't write it.
 */
export async function uninstallArkHooks(
  git: Git,
  logs: readonly ArkHooksLog[],
  o: { readonly replace: readonly string[] },
): Promise<ArkHooksJson & { readonly notes: readonly string[] }> {
  const hooks = await uninstallHooks(git, { tool: ARK_TOOL, also: o.replace });
  const mergeDrivers: MergeDriverResult[] = [];
  const notes: string[] = [];
  for (const l of logs) {
    if (!commitsIndex(l.log)) continue;
    const d = await uninstallMergeDriver(git, { tool: l.name });
    mergeDrivers.push(d);
    if (d.action === "foreign") notes.push(foreignDriverNote(ARK_TOOL, d.name));
  }
  return { ...arkHooksDoc(git, "uninstall", hooks, { mergeDrivers }), notes };
}

/** The config to paste into a hook manager instead of installing shims: ark's four commands. */
export function printArkHooks(git: Git, manager: HookManager): ArkHooksJson {
  const regs: HookRegistration[] = hookRegistrations(arkHookCommands()).map((r) => ({
    tool: ARK_TOOL,
    ...r,
  }));
  return arkHooksDoc(git, "print", null, { snippet: hookSnippet(manager, regs) });
}
