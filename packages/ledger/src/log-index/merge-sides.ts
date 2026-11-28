import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Git } from "../git/git.js";

/**
 * What git hands a merge driver as the labels `%S` (base), `%X` (ours) and `%Y` (theirs). Git before
 * 2.44 doesn't expand them, so the driver gets the placeholders themselves, which `labelsOf` reads
 * as unknown (`null`).
 */
export interface MergeLabels {
  readonly base: string | null;
  readonly ours: string | null;
  readonly theirs: string | null;
}

/** The labels from the three arguments the driver command passes for `%S %X %Y`. */
export function labelsOf(args: {
  readonly S: string;
  readonly X: string;
  readonly Y: string;
}): MergeLabels {
  const known = (value: string, placeholder: string) =>
    value === "" || value === placeholder ? null : value;
  return {
    base: known(args.S, "%S"),
    ours: known(args.X, "%X"),
    theirs: known(args.Y, "%Y"),
  };
}

/** What kind of git operation the merge belongs to. */
export type MergeOperation = "rebase" | "cherry-pick" | "merge";

/** The commits of one merge, or why the driver can't tell which they are. */
export type IdentifiedMerge =
  | {
      readonly identified: true;
      readonly operation: MergeOperation;
      /** HEAD. */
      readonly ours: string;
      /** The commit being rebased, picked or merged. */
      readonly theirs: string;
      /** What git three-way merges `ours` and `theirs` over. */
      readonly base: string;
    }
  | { readonly identified: false; readonly reason: string };

const unknown = (reason: string): IdentifiedMerge => ({ identified: false, reason });

/** `git rebase` steps that merge one commit onto HEAD, with the commit as the next word. */
const REBASE_PICK = /^(?:pick|p|reword|r)\s+([0-9a-f]{4,64})(?:\s|$)/;
/** The step `git cherry-pick` of several commits is on. */
const SEQUENCER_PICK = /^pick\s+([0-9a-f]{4,64})(?:\s|$)/;
const GITHEAD = /^GITHEAD_([0-9a-f]{40}|[0-9a-f]{64})$/;
/** A commit label git writes (2.44+): the abbreviated oid, then the subject in parentheses. */
const COMMIT_LABEL = /^([0-9a-f]{4,64})(?: \(.*\))?$/s;

async function exists(git: Git, path: string): Promise<boolean> {
  return stat(join(git.gitDir, path)).then(
    () => true,
    () => false,
  );
}

async function lastLine(git: Git, path: string, which: "first" | "last"): Promise<string | null> {
  const text = await readFile(join(git.gitDir, path), "utf8").catch(() => null);
  if (text === null) return null;
  const lines = text.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("#"));
  return (which === "first" ? lines[0] : lines.at(-1)) ?? null;
}

async function parentsOf(git: Git, commit: string): Promise<string[]> {
  const r = await git.run(["rev-list", "--parents", "-n", "1", "--end-of-options", commit]);
  return Buffer.from(r.stdout).toString("utf8").trim().split(" ").slice(1);
}

/** The commit an abbreviated (or full) oid names, or `null` when it names none or several. */
async function commitOf(git: Git, abbreviated: string): Promise<string | null> {
  const commit = await git.resolveCommit(abbreviated);
  if (commit === null || !commit.startsWith(abbreviated)) return null;
  return commit;
}

/**
 * `theirs`' merge as a pick: HEAD is ours and the commit's only parent is the base. With git's
 * labels (2.44+), they must say the same: HEAD, the commit, and its parent.
 */
async function pickOf(
  git: Git,
  o: {
    readonly operation: "rebase" | "cherry-pick";
    readonly ours: string;
    readonly abbreviated: string;
    readonly labels: MergeLabels;
  },
): Promise<IdentifiedMerge> {
  const theirs = await commitOf(git, o.abbreviated);
  if (theirs === null) return unknown(`${o.abbreviated} isn't one commit`);
  const parents = await parentsOf(git, theirs);
  const [base] = parents;
  if (base === undefined || parents.length !== 1) {
    return unknown(`${o.abbreviated} is a root or merge commit, which has no one base`);
  }
  const { base: s, ours: x, theirs: y } = o.labels;
  if (s !== null || x !== null || y !== null) {
    const named = y === null ? null : COMMIT_LABEL.exec(y)?.[1];
    if (
      x !== "HEAD" ||
      named === undefined ||
      named === null ||
      !theirs.startsWith(named) ||
      s !== `parent of ${y}`
    ) {
      return unknown("git's labels don't match the commit it is picking");
    }
  }
  return { identified: true, operation: o.operation, ours: o.ours, theirs, base };
}

/**
 * The commits git is merging when it calls the merge driver for `index.md`: ours (HEAD), theirs
 * and the base. Git merges in memory before it writes anything, so neither the work tree nor the
 * index holds the other side yet, and `%S`, `%X` and `%Y` exist only from git 2.44. The commits
 * come from what git records of the operation, in this order of trust, never from a label's wording:
 *
 * - `rebase-merge/done`: the last step, a `pick` (or `reword`), is the commit being rebased; its
 *   base is its parent. This also covers `pull --rebase` and `rebase -i`.
 * - `sequencer/todo`: the first step of a `cherry-pick` of several commits.
 * - `GITHEAD_<oid>` in the environment: the commit being merged, set by `git merge` and
 *   `git pull`; the base is the merge base, which must be unique.
 * - a single `git cherry-pick` leaves no state, so only git's labels (2.44+) name the commit.
 *
 * Whatever it can't tell is `identified: false` with the reason: patch-based rebases and `am -3`
 * (which build a base from blobs), `git merge` of several commits, a `merge`, `exec`, `squash` or
 * `fixup` rebase step, a criss-cross merge (several merge bases), a revert, a stash, or any
 * operation already stopped on a conflict. When git passes labels, they must agree with the
 * commits found. The caller still compares the three files git passed with these commits' blobs.
 */
export async function identifyMerge(
  git: Git,
  o: { readonly env: NodeJS.ProcessEnv; readonly labels: MergeLabels },
): Promise<IdentifiedMerge> {
  for (const stopped of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
    if (await exists(git, stopped)) return unknown(`${stopped} exists: an operation is stopped`);
  }
  if (await exists(git, "rebase-apply")) {
    return unknown("git is applying patches (rebase --apply or am -3), which name no base commit");
  }
  const ours = await git.resolveCommit("HEAD");
  if (ours === null) return unknown("HEAD isn't a commit");
  const heads = Object.keys(o.env)
    .map((k) => GITHEAD.exec(k)?.[1])
    .filter((h): h is string => h !== undefined);
  const rebasing = await exists(git, "rebase-merge");
  const picking = await exists(git, "sequencer");
  if ([rebasing, picking, heads.length > 0].filter(Boolean).length > 1) {
    return unknown("more than one git operation is in progress");
  }

  if (rebasing) {
    const step = await lastLine(git, "rebase-merge/done", "last");
    const abbreviated = step === null ? undefined : REBASE_PICK.exec(step)?.[1];
    if (abbreviated === undefined) {
      return unknown(`the rebase step ${JSON.stringify(step)} isn't a plain pick`);
    }
    return pickOf(git, { operation: "rebase", ours, abbreviated, labels: o.labels });
  }
  if (picking) {
    const step = await lastLine(git, "sequencer/todo", "first");
    const abbreviated = step === null ? undefined : SEQUENCER_PICK.exec(step)?.[1];
    if (abbreviated === undefined) {
      return unknown(`the sequencer step ${JSON.stringify(step)} isn't a cherry-pick`);
    }
    return pickOf(git, { operation: "cherry-pick", ours, abbreviated, labels: o.labels });
  }
  if (heads.length > 1) return unknown("git is merging several commits");

  const [head] = heads;
  if (head !== undefined) {
    const theirs = await git.resolveCommit(head);
    if (theirs === null || theirs !== head) return unknown(`${head} isn't a commit`);
    const r = await git.run(["merge-base", "--all", "--end-of-options", ours, theirs], {
      okCodes: [0, 1],
    });
    const bases = Buffer.from(r.stdout).toString("utf8").split("\n").filter(Boolean);
    const [base] = bases;
    if (base === undefined || bases.length !== 1) {
      return unknown(
        bases.length === 0 ? "the sides have no merge base" : "the sides have several merge bases",
      );
    }
    const { base: s, ours: x } = o.labels;
    if (
      (x !== null && x !== "HEAD") ||
      (s !== null && !(/^[0-9a-f]{4,64}$/.test(s) && base.startsWith(s)))
    ) {
      return unknown("git's labels don't match the merge base it is using");
    }
    return { identified: true, operation: "merge", ours, theirs, base };
  }

  // No state: a single cherry-pick, or an operation the driver doesn't merge (revert, stash,
  // checkout -m). Only git's labels can tell, and only as a cherry-pick's exact shape.
  const { theirs: y } = o.labels;
  const named = y === null ? undefined : COMMIT_LABEL.exec(y)?.[1];
  if (named === undefined) {
    return unknown(
      o.labels.theirs === null
        ? "git doesn't say which operation this is (git before 2.44 passes no labels)"
        : "this isn't a rebase, a merge or a cherry-pick",
    );
  }
  return pickOf(git, { operation: "cherry-pick", ours, abbreviated: named, labels: o.labels });
}
