import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createNormaliser } from "./normalise.mjs";

const facts = {
  iso: new Set(["2026-03-01T09:00:00Z"]),
  stamp: new Set(["20260301T090000Z"]),
  ulid: new Set(["01KJMDEB80P934QNAEF2VVYEP4"]),
  subject: new Set(["aaaaaaaa", "bbbbbbbb"]),
};
const make = (o = {}) =>
  createNormaliser({
    facts,
    freshCommits: [],
    freshSubjects: [],
    texts: [],
    paths: [],
    versions: ["0.12.0"],
    ...o,
  });

describe("normalise", () => {
  it("numbers fresh ids by first appearance, the same id getting the same number", () => {
    const n = make({ freshSubjects: ["zk3m9x2q", "p8w2v4nd"], texts: [] });
    assert.equal(
      n.text("opened zk3m9x2q, linked p8w2v4nd, then zk3m9x2q"),
      "opened <id1>, linked <id2>, then <id1>",
    );
  });

  it("leaves ids that the repository already had as they are, so a swapped link shows", () => {
    const n = make();
    assert.equal(n.text("aaaaaaaa depends on bbbbbbbb"), "aaaaaaaa depends on bbbbbbbb");
    assert.notEqual(make().text("aaaaaaaa -> bbbbbbbb"), make().text("bbbbbbbb -> aaaaaaaa"));
  });

  it("tells a link to the wrong fresh record from a link to the right one", () => {
    const ids = { freshSubjects: ["zk3m9x2q", "p8w2v4nd"] };
    const right = make(ids).text("new zk3m9x2q\nto: zk3m9x2q");
    const wrong = make(ids).text("new zk3m9x2q\nto: p8w2v4nd");
    assert.notEqual(right, wrong);
  });

  it("makes two runs of different ids alike when they relate the same way", () => {
    const a = make({ freshSubjects: ["zk3m9x2q"] }).text("opened zk3m9x2q: zk3m9x2q-title.md");
    const b = make({ freshSubjects: ["p8w2v4nd"] }).text("opened p8w2v4nd: p8w2v4nd-title.md");
    assert.equal(a, b);
  });

  it("replaces fresh times, stamps and dates, and keeps the repository's own", () => {
    const n = make({ texts: ["at: 2026-12-28T14:27:17Z"] });
    assert.equal(
      n.text(
        "at 2026-12-28T14:27:17Z, was 2026-03-01T09:00:00Z, opened 2026-12-28, 20261228T142717Z-nqqz-opened.yaml, 20260301T090000Z-1234-x.yaml",
      ),
      "at <time>, was 2026-03-01T09:00:00Z, opened <date>, <stamp>-<tail1>-opened.yaml, 20260301T090000Z-1234-x.yaml",
    );
  });

  it("gives each fresh event id its own number, and keeps known ones", () => {
    const n = make();
    assert.equal(
      n.text(
        "01MAYGRV3GHPETW5Q5SVKXNQQZ 01MAYGRV3GHPETW5Q5SVKXNQQY 01MAYGRV3GHPETW5Q5SVKXNQQZ 01KJMDEB80P934QNAEF2VVYEP4",
      ),
      "<ulid1> <ulid2> <ulid1> 01KJMDEB80P934QNAEF2VVYEP4",
    );
  });

  it("replaces a fresh commit and its abbreviation by one placeholder, and not other commits", () => {
    const full = "5375053077bb16e2cb0e86ca383fefa418ad5ce4";
    const n = make({ freshCommits: [full] });
    assert.equal(
      n.text(`committed 5375053 (${full}) after 1234567`),
      "committed <commit1> (<commit1>) after 1234567",
    );
  });

  it("replaces the copy's own path and the version, and only whole version numbers", () => {
    const n = make({ paths: [["/tmp/ark-parity/run-1/baseline", "<copy>"]] });
    assert.equal(
      n.text("/tmp/ark-parity/run-1/baseline/repo/docs, 0.12.0, 10.12.0, 0.12.01, @0.12.0"),
      "<copy>/repo/docs, <version>, 10.12.0, 0.12.01, @<version>",
    );
  });

  it("changes nothing else: a word of eight letters is still a word", () => {
    const n = make({ freshSubjects: ["zk3m9x2q"] });
    assert.equal(n.text("template guidance elsewhere"), "template guidance elsewhere");
    assert.notEqual(n.text("whenever"), n.text("whatever"));
  });

  it("finds the new id in a refused draft's file name", () => {
    const n = make({
      texts: ["docs/adr/decisions/pwcswxek-use-rust.md: bad", "docs/issues/events/tmcw9rdg/x"],
    });
    assert.equal(n.text("pwcswxek tmcw9rdg"), "<id1> <id2>");
  });

  it("sorts by a key that doesn't depend on the numbers", () => {
    const a = make({ freshSubjects: ["zk3m9x2q"] });
    const b = make({ freshSubjects: ["p8w2v4nd"] });
    assert.equal(a.sortKey("docs/zk3m9x2q-a.md"), b.sortKey("docs/p8w2v4nd-a.md"));
  });
});
