import { describe, expect, it } from "vitest";
import { runGit } from "./test-support/cli.js";
import {
  ark,
  forkedLogs,
  git,
  gitPassesLabels,
  indexFreshAt,
  indexText,
  openOne,
} from "./test-support/merge-driver.js";

describe("the merge driver: git cherry-pick", () => {
  it.each(["issues", "adr"] as const)(
    "picks a commit of topic onto main, rendering %s's index (a lone pick leaves no state)",
    async (tool) => {
      await using f = await forkedLogs(tool);
      const [pick] = git(f.repo, "rev-list", "--reverse", "main..topic").trim().split("\n");
      if (!gitPassesLabels(f.repo)) {
        // Before git 2.44 nothing names the commit, so the driver leaves git's text merge.
        const r = runGit(f.repo, ["cherry-pick", pick ?? ""]);
        expect(r.status).toBe(1);
        expect(r.stderr).toContain("git before 2.44");
        return;
      }
      git(f.repo, "cherry-pick", pick ?? "");
      expect(git(f.repo, "status", "--short")).toBe("");
      expect(indexFreshAt(f.repo, tool, "main^..main", "main")).toBeNull();
      expect(ark(f.repo, tool, ["index", "--check"]).stdout).toContain("up to date");
    },
  );

  it("picks several commits in a row, each of which conflicts on index.md", async () => {
    await using f = await forkedLogs("issues");
    git(f.repo, "checkout", "-q", "topic");
    const second = openOne(f.repo, "issues", "Topic follow-up");
    git(f.repo, "checkout", "-q", "main");
    git(f.repo, "cherry-pick", "main..topic");
    expect(git(f.repo, "status", "--short")).toBe("");
    expect(indexFreshAt(f.repo, "issues", "HEAD~2..HEAD", "main")).toBeNull();
    expect(await indexText(f.repo, "issues")).toContain(
      `numbers: ${f.main}=1 ${f.topic}=2 ${second}=3`,
    );
  });
});
