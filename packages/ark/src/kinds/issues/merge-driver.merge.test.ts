import { describe, expect, it } from "vitest";
import {
  ark,
  foreignArkRan,
  forkedLogs,
  git,
  indexFreshAt,
  indexText,
} from "./test-support/merge-driver.js";

describe("the merge driver: git merge", () => {
  it.each(["issues", "adr"] as const)(
    "merges topic into main with --no-ff, rendering %s's index as the merge commit's",
    async (tool) => {
      await using f = await forkedLogs(tool);
      git(f.repo, "merge", "--no-ff", "-m", "merge topic", "topic");
      expect(git(f.repo, "status", "--short")).toBe("");
      expect(indexFreshAt(f.repo, tool, "main^..main", "main")).toBeNull();
      expect(await indexText(f.repo, tool)).toContain(`numbers: ${f.main}=1 ${f.topic}=2`);
      expect(ark(f.repo, tool, ["index", "--check"]).stdout).toContain("up to date");
      expect(foreignArkRan(f.repo)).toBe(false);
    },
  );

  it("squashes topic into main, where a merge and a squash number alike", async () => {
    await using f = await forkedLogs("issues");
    git(f.repo, "merge", "--squash", "topic");
    expect(git(f.repo, "status", "--short")).not.toContain("UU");
    git(f.repo, "commit", "-q", "-m", "squash topic");
    expect(indexFreshAt(f.repo, "issues", "main^..main", "main")).toBeNull();
    expect(await indexText(f.repo, "issues")).toContain(`numbers: ${f.main}=1 ${f.topic}=2`);
  });
});
