import { describe, expect, it } from "vitest";
import {
  ark,
  driverRepo,
  foreignArkRan,
  git,
  indexFreshAt,
  indexText,
  logStat,
  openOne,
} from "./test-support/merge-driver.js";

// blog#32: two branches each open an issue, one is merged into main, and the other rebases onto
// main. Both rewrote docs/issues/index.md, so without the driver the rebase stops on it.
describe("issues' merge driver: a rebase", () => {
  it("rebases a branch whose index.md conflicts without stopping, and renders each commit's index", async () => {
    await using repo = await driverRepo("issues");
    git(repo, "checkout", "-q", "-b", "topic");
    const first = openOne(repo, "issues", "Topic task one");
    const second = openOne(repo, "issues", "Topic task two");
    git(repo, "checkout", "-q", "main");
    const mainOne = openOne(repo, "issues", "Main task");

    git(repo, "checkout", "-q", "topic");
    const rebase = git(repo, "rebase", "main");
    expect(rebase).toBe("");
    expect(git(repo, "status", "--short")).toBe("");

    // Every rebased commit holds the index `issues index` renders there; the numbers follow main's.
    expect(indexFreshAt(repo, "issues", "main..topic", "topic")).toBeNull();
    const stat = logStat(repo, "main..topic");
    expect(stat.match(/docs\/issues\/index\.md/g)).toHaveLength(2);
    const index = await indexText(repo, "issues");
    expect(index).toContain(`numbers: ${mainOne}=1 ${first}=2 ${second}=3`);
    expect(index).toMatch(/\| \?1 \| \[Main task\]/);
    expect(index).toMatch(/\| \?2 \| \[Topic task one\]/);
    expect(index).toMatch(/\| \?3 \| \[Topic task two\]/);
    expect(ark(repo, "issues", ["index", "--check"]).stdout).toContain("up to date");
    // The drivers ran the ark of node_modules/.bin (the rebase would have stopped on index.md
    // otherwise), never the failing one that is first on the PATH (ARK-45).
    expect(foreignArkRan(repo)).toBe(false);
  });
});
