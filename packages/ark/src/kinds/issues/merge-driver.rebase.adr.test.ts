import { describe, expect, it } from "vitest";
import {
  accept,
  ark,
  driverRepo,
  foreignArkRan,
  git,
  indexFreshAt,
  indexText,
  openOne,
} from "./test-support/merge-driver.js";

// adr numbers a decision when it is accepted, so a rebase onto a main that accepted another one
// moves the numbers line of every rebased commit.
describe("adr's merge driver: a rebase", () => {
  it("rebases a branch that proposed and accepted a decision onto a main that did too", async () => {
    await using repo = await driverRepo("adr");
    git(repo, "checkout", "-q", "-b", "topic");
    const topic = openOne(repo, "adr", "Use a queue");
    accept(repo, topic);
    git(repo, "checkout", "-q", "main");
    const main = openOne(repo, "adr", "Use a database");
    accept(repo, main);
    expect(await indexText(repo, "adr")).toContain(`numbers: ${main}=1`);

    git(repo, "checkout", "-q", "topic");
    expect(git(repo, "rebase", "main")).toBe("");
    expect(git(repo, "status", "--short")).toBe("");

    expect(indexFreshAt(repo, "adr", "main..topic", "topic")).toBeNull();
    const index = await indexText(repo, "adr");
    expect(index).toContain(`numbers: ${main}=1 ${topic}=2`);
    expect(index).toMatch(/\| ADR-0001 \| \[Use a database\]/);
    expect(index).toMatch(/\| ADR-0002 \| \[Use a queue\]/);
    expect(ark(repo, "adr", ["index", "--check"]).stdout).toContain("up to date");
    // The drivers ran the ark of node_modules/.bin (the rebase would have stopped on index.md
    // otherwise), never the failing one that is first on the PATH (ARK-45).
    expect(foreignArkRan(repo)).toBe(false);
  });
});
