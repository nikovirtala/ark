// The order of events written in one second, for adr accept --copy-scope: one build against itself shows no
// difference in 50 runs, and each change the review made is found in every one of 50 runs.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  BREAKS,
  CASES,
  changed,
  copyOfBuild,
  repeat,
  setUp,
  TIMES,
  tearDown,
  unchangedSide,
} from "./order-support.mjs";

const testCase = CASES.acceptCopyScope;
before(setUp);
after(tearDown);

describe("adr accept --copy-scope, which writes events in one second", () => {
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
