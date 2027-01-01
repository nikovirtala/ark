import {
  type ArkHooksJson,
  type ArkHooksLog,
  type HookManager,
  installArkHooks,
  type JsonValue,
  printArkHooks,
  toolRootArgs,
  UsageError,
  uninstallArkHooks,
} from "@nikovirtala/ledger";
import type { CliIO, GlobalFlags, Outcome } from "@nikovirtala/ledger/cli";
import { KINDS, type KindEntry } from "../kinds.js";
import { kindsThrough, presentKinds } from "./common.js";

// `ark hooks install`, `uninstall` and `print` (ARK-41, ARK-42, ARK-45): the one `ark` registration
// in the clone's git hooks, and the merge driver of each log that commits its index. A kind's
// own `hooks install`, `uninstall` and `print` run the same functions through `through` (the
// kind that was named), with a note, so the two can't differ.

const MANAGERS: readonly HookManager[] = ["lefthook", "husky", "pre-commit"];
const HOOK_ORDER = ["pre-commit", "commit-msg", "pre-push", "post-merge"];

/** The actions this file runs. */
export const REGISTRATION_ACTIONS: readonly string[] = ["install", "uninstall", "print"];

/** A shim line's rank in hook order, for the install text. */
const order = (line: string): number => HOOK_ORDER.findIndex((h) => line.endsWith(`/${h}`));

export interface RegistrationContext {
  readonly io: CliIO;
  readonly flags: GlobalFlags;
  readonly values: Readonly<Record<string, unknown>>;
  readonly positionals: readonly string[];
}

/** The kind whose command ran the action (`<kind> hooks install`), for `ark hooks` to act for. */
export interface Through {
  readonly kind: KindEntry;
}

/**
 * The outcome of an action: `doc` with `--json` (through a kind, the kind's own document of it, with
 * `own`, the notes of ark's install), else `text`; `notes` on stderr either way.
 */
async function outcome(
  through: Through | null,
  doc: ArkHooksJson,
  text: string,
  notes: readonly string[],
  own: readonly string[] = [],
): Promise<Outcome> {
  const json =
    through === null
      ? (doc as unknown as JsonValue)
      : ((await through.kind.loadHooksDocument())(doc, own) as unknown as JsonValue);
  return { exit: 0, json, text, notes };
}

/** The logs `ark hooks` acts on, opened as the hooks read them. */
async function openLogs(
  ctx: RegistrationContext,
  through: Through | null,
): Promise<{ readonly logs: ArkHooksLog[]; readonly notes: string[] }> {
  const where = { tree: "worktree" } as const;
  const kinds =
    through === null
      ? await presentKinds(ctx.io, where)
      : await kindsThrough(ctx.io, where, through.kind);
  const logs: ArkHooksLog[] = [];
  const notes: string[] = [];
  for (const kind of kinds) {
    // `--root` names the log of the kind that was named; the others are found by their config.
    const root = through?.kind === kind ? ctx.flags.root : null;
    const log = await kind.loadToolLog({ cwd: ctx.io.cwd, env: ctx.io.env, root });
    logs.push({ name: kind.name, log });
    notes.push(...log.notes);
    if (through?.kind === kind && toolRootArgs(log, kind.name).length > 0) {
      notes.push(
        `the log at ${log.layout.root} is found only through --root, so ark hooks run pre-commit, trailers and verify don't see it: put \`root = "${log.layout.root}"\` under \`[log]\` in ${kind.configFile} at the repository root; its merge driver passes --root`,
      );
    }
  }
  return { logs, notes };
}

/**
 * `hooks install | uninstall | print --manager …`. Throws `UsageError` for a misplaced `--manager`,
 * a missing or unknown manager, and (for `ark hooks`, which has no kind to name) a repository with
 * no kind.
 */
export async function runRegistration(
  action: string,
  ctx: RegistrationContext,
  o: { readonly version: string; readonly usage: string; readonly through?: Through },
): Promise<Outcome> {
  const through = o.through ?? null;
  const manager = ctx.values.manager;
  if (manager !== undefined && action !== "print") {
    throw new UsageError(`--manager goes with hooks print only; usage: ${o.usage}`);
  }
  const [, argument] = ctx.positionals;
  if (argument !== undefined) {
    throw new UsageError(`unexpected argument ${JSON.stringify(argument)}; usage: ${o.usage}`);
  }
  if (action === "print") {
    if (manager === undefined) {
      throw new UsageError("hooks print needs --manager lefthook, husky or pre-commit");
    }
    if (!(MANAGERS as readonly unknown[]).includes(manager)) {
      throw new UsageError(
        `unknown hook manager ${JSON.stringify(manager)}; use lefthook, husky or pre-commit`,
      );
    }
  }
  const { logs, notes } = await openLogs(ctx, through);
  const first = logs[0]?.log;
  if (first === undefined) throw new UsageError("no log to act on");
  const replace = KINDS.map((k) => k.name);
  const said = (done: string): string[] =>
    through === null ? [] : [`${done} for every log, as ark hooks ${action} does`];
  switch (action) {
    case "install": {
      const { notes: own, ...doc } = await installArkHooks(first.git, logs, {
        running: o.version,
        replace,
      });
      const lines = [
        ...[...doc.written, ...doc.unchanged]
          .map((p) => `${doc.written.includes(p) ? "wrote" : "unchanged"} ${p}`)
          .sort((a, b) => order(a) - order(b)),
        ...doc.mergeDrivers.map((d) => `${d.action} merge driver ${d.name}`),
        `ark hooks: ${doc.registrations.map((r) => r.hook).join(", ")}`,
      ];
      return outcome(
        through,
        doc,
        lines.join("\n"),
        [...notes, ...said("registered ark's hooks and merge drivers"), ...own],
        own,
      );
    }
    case "uninstall": {
      const { notes: own, ...doc } = await uninstallArkHooks(first.git, logs, { replace });
      const hooks =
        doc.written.length === 0
          ? ["ark hooks were not installed"]
          : doc.written.map((p) => `removed ark from ${p}`);
      const drivers = doc.mergeDrivers
        .filter((d) => d.action === "removed")
        .map((d) => `removed merge driver ${d.name}`);
      const text = (
        doc.written.length === 0 && drivers.length > 0 ? drivers : [...hooks, ...drivers]
      ).join("\n");
      return outcome(through, doc, text, [
        ...notes,
        ...said("removed ark's hooks and merge drivers"),
        ...own,
      ]);
    }
    default: {
      const doc = printArkHooks(first.git, manager as HookManager);
      return outcome(through, doc, doc.snippet ?? "", [...notes, ...said("printed ark's hooks")]);
    }
  }
}
