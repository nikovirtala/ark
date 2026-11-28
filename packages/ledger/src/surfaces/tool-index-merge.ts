import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { withGitOperation } from "../git/operation.js";
import { refReader } from "../git/tree.js";
import { firstLine } from "../log-index/copies.js";
import { mergeLog } from "../log-index/merge-log.js";
import { identifyMerge, labelsOf } from "../log-index/merge-sides.js";
import { indexPath } from "../log-index/tool-render.js";
import type { LogIndexCheckOptions } from "./tool-index.js";
import type { ToolLog } from "./tool-log.js";

/**
 * What git passes a merge driver, in the order the driver command lists it: `%O %A %B %L %P %S %X
 * %Y` (gitattributes "Defining a custom merge driver"). The three files are temporary, relative to
 * the work tree's top, and `current` is where the result goes.
 */
export interface IndexMergeArgs {
  /** `%O`: the common ancestor's version. */
  readonly ancestor: string;
  /** `%A`: our version, which the driver overwrites with the result. */
  readonly current: string;
  /** `%B`: the other side's version. */
  readonly other: string;
  /** `%L`: the conflict marker size. */
  readonly markerSize: string;
  /** `%P`: the path the result is stored at. */
  readonly path: string;
  /** `%S %X %Y`: the labels of the base, ours and theirs; the placeholders themselves before git 2.44. */
  readonly labels: { readonly S: string; readonly X: string; readonly Y: string };
}

/** What `runLogIndexMerge` did with `current`. */
export interface IndexMergeRun {
  /** `true`: `current` holds the index `<tool> index` renders for the merge, and git can go on. */
  readonly merged: boolean;
  /**
   * With `merged: false`: whether `current` holds conflict markers (git must stop), as against a
   * text merge that was clean.
   */
  readonly conflicted: boolean;
  /** With `merged: false`: why the driver left git's own merge. */
  readonly reason: string | null;
}

/** What the driver runs in: its environment and directory. */
export interface MergeEnv {
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
}

const NO_NUMBERS = "the numbers can't be projected (a shallow clone?)";

/** Whether `a` and `b` hold the same bytes. */
const sameBytes = (a: Uint8Array | null, b: Uint8Array): boolean =>
  a !== null && Buffer.compare(a, b) === 0;

/** The index text for the merge `args` describes, or the reason it can't be told with certainty. */
async function mergedIndex(
  log: ToolLog,
  t: LogIndexCheckOptions & { readonly index: string },
  args: IndexMergeArgs,
  o: MergeEnv,
): Promise<{ readonly text: string } | { readonly reason: string }> {
  const { git, layout } = log;
  const path = indexPath(layout);
  if (t.index !== "committed") return { reason: `[log] index isn't "committed" in ${t.tool}.toml` };
  if (args.path !== path) return { reason: `git is merging ${args.path}, not ${path}` };
  const found = await identifyMerge(git, { env: o.env, labels: labelsOf(args.labels) });
  if (!found.identified) return { reason: found.reason };

  // The commits are inferred from git's state, so the three files git passed must be theirs.
  const [ancestor, current, other] = await Promise.all(
    [args.ancestor, args.current, args.other].map((f) => readFile(resolve(o.cwd, f))),
  );
  const [base, ours, theirs] = await Promise.all([
    refReader(git, found.base),
    refReader(git, found.ours),
    refReader(git, found.theirs),
  ]);
  for (const [name, reader, bytes] of [
    ["the base", base, ancestor],
    ["HEAD", ours, current],
    ["the other side", theirs, other],
  ] as const) {
    if (bytes === undefined || !sameBytes(await reader.read(path), bytes)) {
      return { reason: `${path} in ${name} isn't the file git is merging` };
    }
  }

  const merged = await mergeLog({ base, ours, theirs }, layout, {
    objectFormat: await git.objectFormat(),
  });
  if (!merged.merged) return { reason: merged.reason };
  const render = (merging: readonly string[]) =>
    t.render(git, { tree: merged.tree, history: found.ours, merging });
  if (found.operation !== "merge") {
    const text = await render([]);
    return text === null ? { reason: NO_NUMBERS } : { text };
  }
  // A merge's result has both parents; a squash merge's has one, and git calls the driver the
  // same way for both, with no state that tells them apart (the command line doesn't either:
  // branch.<name>.mergeOptions can add --squash). The numbers differ only when the other side
  // holds main's commits that HEAD lacks, such as merging main into a branch; then the driver
  // can't know which index the commit needs, so it leaves the text merge.
  const [merge, squash] = [await render([found.theirs]), await render([])];
  if (merge === null || squash === null) return { reason: NO_NUMBERS };
  if (merge !== squash) {
    return {
      reason:
        "its numbers depend on whether this is a merge or a squash merge, which git doesn't tell a merge driver",
    };
  }
  return { text: merge };
}

/** git's own text merge of the three files into `current`: today's result without the driver. */
async function textMerge(
  log: ToolLog,
  args: IndexMergeArgs,
  cwd: string,
): Promise<{ readonly conflicted: boolean }> {
  const labels = labelsOf(args.labels);
  const [ours, base, theirs] = [
    labels.ours ?? "ours",
    labels.base ?? "base",
    labels.theirs ?? "theirs",
  ];
  const size = /^[1-9][0-9]{0,2}$/.test(args.markerSize) ? args.markerSize : "7";
  // merge-file exits with the number of conflicts, or 255 when it can't merge.
  const r = await log.git.run(
    [
      "merge-file",
      `--marker-size=${size}`,
      "-L",
      ours,
      "-L",
      base,
      "-L",
      theirs,
      resolve(cwd, args.current),
      resolve(cwd, args.ancestor),
      resolve(cwd, args.other),
    ],
    { okCodes: Array.from({ length: 128 }, (_, i) => i) },
  );
  return { conflicted: r.code > 0 };
}

/**
 * `<tool> index --merge`, git's merge driver for `<root>/index.md`. The index is a projection of the
 * log's events, which never collide (each is a file of its own), so when git can't merge the
 * index's text the driver renders what the merged log holds instead: it identifies the commits
 * git is merging (`identifyMerge`), builds the merged log in memory from their trees (`mergeLog`),
 * and renders it with HEAD as the history, as `<tool> index` does for the commit that results.
 *
 * It never guesses. When anything about the merge is uncertain (an operation it can't identify,
 * files that aren't the commits' own, a path both sides changed, numbers it can't project, any
 * error), it leaves git's text merge in `current`, with the same labels git would use, and says
 * why. A text merge with conflicts makes git stop as it does without the driver.
 */
export async function runLogIndexMerge(
  log: ToolLog,
  t: LogIndexCheckOptions & { readonly index: string },
  args: IndexMergeArgs,
  o: MergeEnv,
): Promise<IndexMergeRun> {
  return withGitOperation(async () => {
    let reason: string;
    try {
      const r = await mergedIndex(log, t, args, o);
      if ("text" in r) {
        await writeFile(resolve(o.cwd, args.current), r.text);
        return { merged: true, conflicted: false, reason: null };
      }
      reason = r.reason;
    } catch (err) {
      reason = firstLine(err);
    }
    try {
      const { conflicted } = await textMerge(log, args, o.cwd);
      return { merged: false, conflicted, reason };
    } catch (err) {
      // Nothing was merged: git must see a conflict, and a person must read the three versions.
      return {
        merged: false,
        conflicted: true,
        reason: `${reason}; git merge-file failed: ${firstLine(err)}`,
      };
    }
  });
}
