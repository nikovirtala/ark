// The order of events written in one second, for issues new with relations: one build against itself shows no
// difference in 50 runs (the changes the review made: order-new-breaks.test.mjs).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CASES, copyOfBuild, repeat, setUp, tearDown, unchangedSide } from "./order-support.mjs";

const testCase = CASES.newWithRelations;
before(setUp);
after(tearDown);

describe("issues new with relations, which writes events in one second", () => {
  it("does write them", async () => {
    const [r] = await repeat(testCase, unchangedSide(), 1);
    assert.equal(r.error, null, String(r.error));
    assert.equal(r.equal, true, r.diff.join("\n"));
    assert.match(r.baseline, /event times agree/);
  });

  it("shows no difference against the same build in 50 runs", async () => {
    const results = await repeat(testCase, await (await copyOfBuild("same")).side("same build"));
    assert.deepEqual(
      results.filter((r) => !r.equal).map((r) => r.diff.join("\n")),
      [],
    );
  });
});
