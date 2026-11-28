import { overlayTree, type TreeEntry, type TreeReader } from "../git/tree.js";
import type { LogLayout } from "../identity/layout.js";
import { indexPath } from "./tool-render.js";

/** The three trees of a merge: the common base, and the two sides, ours being what HEAD holds. */
export interface MergeSides {
  readonly base: TreeReader;
  readonly ours: TreeReader;
  readonly theirs: TreeReader;
}

/** What `mergeLog` found: the merged log, or the first reason it can't say what the merge holds. */
export type LogMerge =
  | { readonly merged: true; readonly tree: TreeReader }
  | { readonly merged: false; readonly reason: string };

const shown = (paths: readonly string[]) =>
  paths.length <= 3
    ? paths.join(", ")
    : `${paths.slice(0, 3).join(", ")} and ${paths.length - 3} more`;

/**
 * The log under `layout.root` as git's merge of `sides` leaves it, built in memory. Every path
 * under the root except the generated `index.md` is merged three-way by its blob: the same on both
 * sides, or changed on one side only, takes that side (an addition or a deletion too). Both
 * sides changing a path differently, or an entry that isn't a regular file, gives no merge
 * (`merged: false`): the log's events are files of their own, so that never happens to a log that
 * only its tool wrote, and a person must look at it. Only the log's own files are merged, so the
 * result is the tree to render the log's index from, not a commit's tree. `o.objectFormat` is the
 * repository's, for the oids of the files taken from the other side.
 */
export async function mergeLog(
  sides: MergeSides,
  layout: LogLayout,
  o: { readonly objectFormat?: "sha1" | "sha256" } = {},
): Promise<LogMerge> {
  const index = indexPath(layout);
  const list = async (tree: TreeReader) =>
    new Map((await tree.list(layout.root)).filter((e) => e.path !== index).map((e) => [e.path, e]));
  const [base, ours, theirs] = await Promise.all([
    list(sides.base),
    list(sides.ours),
    list(sides.theirs),
  ]);
  const odd = [base, ours, theirs].flatMap((m) =>
    [...m.values()].filter((e) => e.type !== "file").map((e) => e.path),
  );
  if (odd.length > 0) {
    return { merged: false, reason: `${shown([...new Set(odd)].sort())} isn't a regular file` };
  }
  const oid = (e: TreeEntry | undefined) => e?.oid ?? null;
  const take: string[] = [];
  const deleted: string[] = [];
  const conflicts: string[] = [];
  for (const path of new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])) {
    const [was, mine, theirOid] = [oid(base.get(path)), oid(ours.get(path)), oid(theirs.get(path))];
    if (mine === theirOid || theirOid === was) continue;
    if (mine === was) (theirOid === null ? deleted : take).push(path);
    else conflicts.push(path);
  }
  if (conflicts.length > 0) {
    return { merged: false, reason: `both sides changed ${shown(conflicts.sort())}` };
  }
  const files = await sides.theirs.readMany(take);
  if (files.size !== take.length) {
    return { merged: false, reason: "a file of the other side couldn't be read" };
  }
  return {
    merged: true,
    tree: overlayTree(sides.ours, Object.fromEntries(files), {
      ...(o.objectFormat === undefined ? {} : { objectFormat: o.objectFormat }),
      deleted,
    }),
  };
}
