import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runGit } from "./test-support/cli.js";
import { ark, driverRepo, git, gitPassesLabels, openOne } from "./test-support/merge-driver.js";

// A real conflict is one a person must resolve: both branches changed the same description. The
// driver can't say what the merged log holds then, so it leaves git's text merge of index.md.
describe("the merge driver: a conflict that is real", () => {
  it("stops the rebase and leaves index.md conflicted, not guessed", async () => {
    await using repo = await driverRepo("issues");
    const shared = openOne(repo, "issues", "Shared task");
    git(repo, "checkout", "-q", "-b", "topic");
    ark(repo, "issues", ["edit", shared, "--section", "goal=Topic's goal.", "--no-commit"]);
    openOne(repo, "issues", "Topic task", { commit: false });
    git(repo, "commit", "-q", "-m", "docs(issues): topic work");
    git(repo, "checkout", "-q", "main");
    ark(repo, "issues", ["edit", shared, "--section", "goal=Main's goal.", "--no-commit"]);
    openOne(repo, "issues", "Main task", { commit: false });
    git(repo, "commit", "-q", "-m", "docs(issues): main work");

    git(repo, "checkout", "-q", "topic");
    const rebase = runGit(repo, ["rebase", "main"]);
    expect(rebase.status).toBe(1);
    expect(rebase.stderr + rebase.stdout).toContain(
      "CONFLICT (content): Merge conflict in docs/issues/index.md",
    );
    expect(rebase.stderr).toContain(
      "docs/issues/index.md was merged as text, not rendered (both sides changed docs/issues/items/",
    );
    expect(rebase.stderr).toContain("run issues index after the merge");
    const status = git(repo, "status", "--short");
    expect(status).toMatch(/^UU docs\/issues\/index\.md$/m);
    expect(status).toMatch(/^UU docs\/issues\/items\/.*shared-task\.md$/m);

    const index = await readFile(join(repo.root, "docs/issues/index.md"), "utf8");
    // git's own text merge, with the labels git gave (from 2.44): HEAD and the commit rebased.
    expect(index).toMatch(/^<<<<<<< (?:HEAD|ours)$/m);
    expect(index).toMatch(
      gitPassesLabels(repo)
        ? /^>>>>>>> [0-9a-f]{7} \(docs\(issues\): topic work\)$/m
        : /^>>>>>>> theirs$/m,
    );
    expect(index).toContain("Main task");
    expect(index).toContain("Topic task");
    // Nothing was guessed: `issues index` renders it once a person has settled the description.
    git(repo, "rebase", "--abort");
    expect(git(repo, "status", "--short")).toBe("");
  });
});
