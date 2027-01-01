import {
  Git,
  indexReader,
  refReader,
  type TreeReader,
  UsageError,
  worktreeReader,
} from "@nikovirtala/ledger";
import type { CliIO, GlobalFlags } from "@nikovirtala/ledger/cli";
import { KINDS, type KindEntry } from "../kinds.js";
import { kindsIn, noKindMessage } from "../kinds-present.js";

/** Which tree decides what kinds a command acts on: the same one the command reads. */
export type Where =
  | { readonly tree: "worktree" }
  | { readonly tree: "index" }
  | { readonly tree: "ref"; readonly ref: string };

/** The `--ref` of the flags as a place to look, else the work tree. */
export const whereOfRef = (flags: GlobalFlags): Where =>
  flags.ref === null ? { tree: "worktree" } : { tree: "ref", ref: flags.ref };

async function readerOf(git: Git, where: Where): Promise<TreeReader> {
  switch (where.tree) {
    case "worktree":
      return worktreeReader(git);
    case "index":
      return indexReader(git);
    case "ref":
      return refReader(git, where.ref);
  }
}

/**
 * The kinds the repository at `io.cwd` has in `where`, in `KINDS` order (ARK-18). Throws
 * `UsageError` naming the commands that start a log when it has none (ARK-46).
 */
export async function presentKinds(io: CliIO, where: Where): Promise<readonly KindEntry[]> {
  const git = await Git.open(io.cwd, { env: io.env });
  const present = await kindsIn(await readerOf(git, where));
  if (present.length === 0) throw new UsageError(noKindMessage());
  return present;
}

/**
 * The kinds that the repository has in `where`, and `through`, the kind that a command named,
 * whether or not it has a log yet: `<kind> hooks install` works in a repository where that log is
 * the first. In `KINDS` order.
 */
export async function kindsThrough(
  io: CliIO,
  where: Where,
  through: KindEntry,
): Promise<readonly KindEntry[]> {
  const git = await Git.open(io.cwd, { env: io.env });
  const present = await kindsIn(await readerOf(git, where));
  return KINDS.filter((k) => k === through || present.includes(k));
}

/** `a, b or c`, for a message. */
function orList(items: readonly string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

/**
 * `--root` names one log, so it needs a kind. The error says how to name the log through a kind and
 * how to make the suite commands and `ark mcp` see a log kept elsewhere: its config file, at the
 * repository's root, with `[log] root`.
 */
export function rejectRoot(flags: GlobalFlags, command: string): void {
  if (flags.root === null) return;
  const through = KINDS.map((k) => `ark ${k.name} ${command} --root <dir>`);
  const files = KINDS.map((k) => k.configFile);
  throw new UsageError(
    `ark ${command} does not take --root: it acts on every log the repository has, and --root names one log; use ${orList(through)}. To make ark ${command} and ark mcp see a log kept elsewhere, put \`root = "<dir>"\` under \`[log]\` in ${orList(files)} at the repository root`,
  );
}

/** The strings of `all` without repeats, in the order they first appear. */
export const unique = (all: readonly string[]): string[] => [...new Set(all)];
