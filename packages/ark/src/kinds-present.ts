import {
  classifyPath,
  Git,
  type GitOptions,
  normalizeLayout,
  parseEventFileName,
  refReader,
  type TreeReader,
  worktreeReader,
} from "@nikovirtala/ledger";
import { KINDS, type KindEntry } from "./kinds.js";

/**
 * Whether `kind` has a log in `tree` (ARK-18): its config file at the repository root (even when
 * that file's `[log] root` names another folder), its config file in its default root, or at
 * least one event file under the default root's `events/<subject>/`. A folder with no event in it
 * and a file that isn't an event, such as a `README.md`, don't count.
 */
export async function hasKind(tree: TreeReader, kind: KindEntry): Promise<boolean> {
  if ((await tree.read(kind.configFile)) !== null) return true;
  if ((await tree.read(`${kind.defaultRoot}/${kind.configFile}`)) !== null) return true;
  const layout = normalizeLayout({ root: kind.defaultRoot });
  const entries = await tree.list(`${layout.root}/${layout.events}`);
  return entries.some((e) => {
    if (e.type !== "file") return false;
    const where = classifyPath(layout, e.path);
    return (
      where.area === "event" && where.subject !== null && parseEventFileName(where.file) !== null
    );
  });
}

/** The kinds of `KINDS` that have a log in `tree`, in the list's order. */
export async function kindsIn(tree: TreeReader): Promise<readonly KindEntry[]> {
  const present: KindEntry[] = [];
  for (const kind of KINDS) if (await hasKind(tree, kind)) present.push(kind);
  return present;
}

/**
 * The kinds the git repository at `cwd` has, read from its work tree with the caller's git
 * options. A server reads this once, when it starts, as it reads the policies. Throws
 * `NotARepositoryError` outside a repository.
 */
export async function kindsPresent(
  cwd: string,
  gitOptions?: GitOptions,
): Promise<readonly KindEntry[]> {
  const git = await Git.open(cwd, gitOptions);
  return kindsIn(worktreeReader(git));
}

/**
 * The kinds the git repository at `cwd` has as of `ref` (a git ref), or in its work tree when `ref`
 * is `null`. Throws `NotARepositoryError` outside a repository and `RefNotFoundError` for a ref
 * that names no commit.
 */
export async function kindsAt(
  cwd: string,
  ref: string | null,
  gitOptions?: GitOptions,
): Promise<readonly KindEntry[]> {
  const git = await Git.open(cwd, gitOptions);
  return kindsIn(ref === null ? worktreeReader(git) : await refReader(git, ref));
}

/**
 * What a command tells a person whose repository has no kind: `this repository has no adr or
 * issues log; start one with ark adr init and ark issues init` (ARK-46).
 */
export function noKindMessage(): string {
  const commands = KINDS.map((k) => k.initCommand);
  const start =
    commands.length < 2
      ? commands.join("")
      : `${commands.slice(0, -1).join(", ")} and ${commands.at(-1)}`;
  return `this repository has no ${KINDS.map((k) => k.name).join(" or ")} log; start one with ${start}`;
}
