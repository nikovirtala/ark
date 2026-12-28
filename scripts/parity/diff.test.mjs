import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyAllowed, checkAllowed } from "./allowed.mjs";
import { lineDiff } from "./diff.mjs";

describe("lineDiff", () => {
  it("is empty for equal documents", () => {
    assert.deepEqual(lineDiff("a\nb\n", "a\nb\n"), []);
  });

  it("shows the changed line with its neighbours", () => {
    const d = lineDiff("exit 0\none\ntwo\nthree\n", "exit 0\none\n2\nthree\n");
    assert.deepEqual(d, [
      "--- baseline",
      "+++ candidate",
      "@@",
      " exit 0",
      " one",
      "-two",
      "+2",
      " three",
      " ",
    ]);
  });

  it("shows an added and a removed line", () => {
    const d = lineDiff("a\nb\n", "a\nb\nc\n");
    assert.ok(d.includes("+c"));
    assert.ok(lineDiff("a\nb\nc\n", "a\nb\n").includes("-c"));
  });

  it("separates distant changes into hunks", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    const changed = lines.map((l, i) => (i === 2 || i === 27 ? `${l}!` : l));
    const d = lineDiff(`${lines.join("\n")}\n`, `${changed.join("\n")}\n`);
    assert.equal(d.filter((l) => l === "@@").length, 2);
  });
});

describe("allowed differences", () => {
  const entry = {
    command: "issues close",
    baseline: "closed ?1",
    candidate: "Closed ?1",
    requirement: "ARK-99",
    reason: "A test",
  };

  it("starts empty in the repository", async () => {
    const { ALLOWED_DIFFERENCES } = await import("./allowed.mjs");
    assert.deepEqual(ALLOWED_DIFFERENCES, []);
  });

  it("replaces the two texts by one marker in the matching command only", () => {
    const hit = applyAllowed(
      [entry],
      { command: "issues close", repo: "fixture" },
      "x closed ?1",
      "x Closed ?1",
    );
    assert.equal(hit.baseline, hit.candidate);
    assert.deepEqual(hit.used, [0]);
    const other = applyAllowed(
      [entry],
      { command: "issues start", repo: "fixture" },
      "x closed ?1",
      "x Closed ?1",
    );
    assert.notEqual(other.baseline, other.candidate);
    assert.deepEqual(other.used, []);
  });

  it("doesn't hide a different change next to the allowed one", () => {
    const r = applyAllowed(
      [entry],
      { command: "issues close", repo: "r" },
      "closed ?1\nexit 0",
      "Closed ?1\nexit 1",
    );
    assert.notEqual(r.baseline, r.candidate);
  });

  it("needs the text on both sides", () => {
    const r = applyAllowed(
      [entry],
      { command: "issues close", repo: "r" },
      "closed ?1",
      "closed ?1",
    );
    assert.deepEqual(r.used, []);
  });

  it("limits an entry to its repository", () => {
    const r = applyAllowed(
      [{ ...entry, repo: "ark" }],
      { command: "issues close", repo: "fixture" },
      "closed ?1",
      "Closed ?1",
    );
    assert.deepEqual(r.used, []);
  });

  it("is an error when an entry matches nothing, has no requirement id or no reason", () => {
    assert.equal(checkAllowed([entry], new Set([0])).length, 0);
    assert.match(checkAllowed([entry], new Set()).join("\n"), /matches nothing/);
    assert.match(
      checkAllowed([{ ...entry, requirement: "x" }], new Set([0])).join("\n"),
      /not a requirement id/,
    );
    assert.match(checkAllowed([{ ...entry, reason: "" }], new Set([0])).join("\n"), /no reason/);
  });
});
