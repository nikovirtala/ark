import { describe, expect, it } from "vitest";
import { runGit } from "./test-support/cli.js";
import { forkedLogs, git } from "./test-support/merge-driver.js";

// Merging main into a branch makes a merge commit and a squash commit number differently, and git
// calls the driver the same way for both with nothing that tells them apart: no state is written
// before the merge, and the command line isn't the whole story (branch.<name>.mergeOptions,
// abbreviated options, a message that holds "--squash"). Every spelling must stop on index.md as
// it would without the driver, never commit an index numbered for the other kind of merge.
const CASES: readonly (readonly [
  name: string,
  args: readonly string[],
  config?: readonly string[],
])[] = [
  ["git merge", ["merge", "--no-edit", "main"]],
  ["git merge --squash", ["merge", "--squash", "main"]],
  [
    "branch.topic.mergeOptions = --squash",
    ["merge", "--no-edit", "main"],
    ["branch.topic.mergeOptions", "--squash"],
  ],
  ["the abbreviation --squ", ["merge", "--squ", "main"]],
  ["a message that holds --squash", ["merge", "-m", "not a --squash merge", "main"]],
  ["--squash --no-squash", ["merge", "--squash", "--no-squash", "--no-edit", "main"]],
  ["global options first", ["-C", ".", "-c", "x.y=z", "merge", "--squash", "main"]],
  ["git pull --squash", ["pull", "--no-rebase", "--squash", ".", "main"]],
  ["git pull --no-rebase", ["pull", "--no-rebase", "--no-edit", ".", "main"]],
  ["an alias for merge --squash", ["sq", "main"], ["alias.sq", "merge --squash"]],
  [
    "a shell alias that runs git merge --squash",
    ["bsq", "main"],
    ["alias.bsq", "!git merge --squash"],
  ],
];

describe("the merge driver: merging main into a branch", () => {
  it("stops on index.md for every way of asking for a merge or a squash", async () => {
    await using f = await forkedLogs("issues");
    git(f.repo, "checkout", "-q", "topic");
    const head = git(f.repo, "rev-parse", "HEAD").trim();
    for (const [name, args, config] of CASES) {
      if (config !== undefined) git(f.repo, "config", ...config);
      const r = runGit(f.repo, args, { env: { GIT_EDITOR: "true" } });
      expect(r.status, `${name}\n${r.stdout}${r.stderr}`).not.toBe(0);
      expect(r.stderr, name).toContain(
        "docs/issues/index.md was merged as text, not rendered (its numbers depend on whether this is a merge or a squash merge",
      );
      expect(git(f.repo, "status", "--short"), name).toMatch(/^UU docs\/issues\/index\.md$/m);
      git(f.repo, "reset", "-q", "--hard", head);
      runGit(f.repo, ["merge", "--abort"]);
      if (config !== undefined) git(f.repo, "config", "--unset", config[0] ?? "");
      expect(git(f.repo, "rev-parse", "HEAD").trim(), name).toBe(head);
    }
  });
});
