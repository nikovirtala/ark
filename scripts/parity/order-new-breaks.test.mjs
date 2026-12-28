// The order of events written in one second, for issues new with relations: one build against itself shows no
// each change the review made is found in every one of 50 runs (the same build: order-new.test.mjs).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  BREAKS,
  CASES,
  changed,
  repeat,
  setUp,
  TIMES,
  tearDown,
  unchangedSide,
} from "./order-support.mjs";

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

  for (const [name, change] of Object.entries(BREAKS)) {
    it(`${name} is found in every one of 50 runs`, async () => {
      const results = await repeat(testCase, await changed(change(testCase.tool)));
      for (const r of results) assert.equal(r.error, null, String(r.error));
      assert.equal(
        results.filter((r) => r.equal).length,
        0,
        `${results.filter((r) => r.equal).length} of ${TIMES} runs saw no difference`,
      );
    });
  }
});
