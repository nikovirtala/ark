import { describe, expect, it } from "vitest";
import { runGit, runIssues } from "./test-support/cli.js";
import { ark, forkedLogs, git, indexFreshAt } from "./test-support/merge-driver.js";

// Without the driver (a fresh clone, CI, a clone that never ran `hooks install`) nothing changes
// from before: the rebase stops on index.md, and doctor names the fix.
describe("without the merge driver in the clone", () => {
  it("stops the rebase on index.md as before, and doctor says how to install the driver", async () => {
    await using f = await forkedLogs("issues", { driver: false });
    git(f.repo, "checkout", "-q", "topic");
    const rebase = runGit(f.repo, ["rebase", "main"]);
    expect(rebase.status).toBe(1);
    expect(rebase.stdout + rebase.stderr).toContain(
      "CONFLICT (content): Merge conflict in docs/issues/index.md",
    );
    expect(rebase.stderr).not.toContain("merged as text");
    expect(git(f.repo, "status", "--short")).toMatch(/^UU docs\/issues\/index\.md$/m);
    git(f.repo, "rebase", "--abort");

    const doctor = runIssues(f.repo, ["doctor"]);
    expect(doctor.stdout).toContain(
      "this clone lacks issues's merge driver issues-index for docs/issues/index.md",
    );
    expect(doctor.stdout).toContain("run issues doctor --fix-clone to install it");
    // verify doesn't fail on it: CI and fresh clones have no driver.
    expect(ark(f.repo, "issues", ["verify"]).status).toBe(0);

    // The fix, then the same rebase goes through.
    expect(runIssues(f.repo, ["doctor", "--fix-clone"]).stdout).toContain(
      "installed merge driver issues-index",
    );
    git(f.repo, "rebase", "main");
    expect(indexFreshAt(f.repo, "issues", "main..topic", "topic")).toBeNull();
  });

  it("init notes the missing driver when it writes the attribute line", async () => {
    await using f = await forkedLogs("issues", { driver: false });
    const init = ark(f.repo, "issues", [
      "init",
      "--setup",
      "--no-commit",
      "--force",
      "gitattributes.issues",
    ]);
    expect(init.stderr).toContain("names the merge driver issues-index");
    expect(init.stderr).toContain("run issues hooks install");
  });
});
