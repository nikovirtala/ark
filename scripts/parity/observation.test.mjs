import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createNormaliser, stampMs, ulidMs } from "./normalise.mjs";
import { eventTimes, render, segments, wordLikeIds } from "./observation.mjs";
import { eventOrder } from "./runner.mjs";

const AT = "2026-12-28T14:27:17Z";
const ULID = "01MAYGRV3GHPETW5Q5SVKXNQQZ"; // 2026-12-28T14:27:17 (to the second)
const event = (o = {}) => `id: ${o.id ?? ULID}\nsubject: aaaaaaaa\nat: ${o.at ?? AT}\n`;

describe("an event's own times", () => {
  const path = "docs/issues/events/aaaaaaaa/20261228T142717Z-nqqz-opened.yaml";

  it("decodes the stamp and the time of the id", () => {
    assert.equal(stampMs("20261228T142717Z"), Date.parse(AT));
    assert.equal(Math.floor(ulidMs(ULID) / 1000), Math.floor(Date.parse(AT) / 1000));
  });

  it("agree when `at`, the file name and the id say the same second and the same end", () => {
    assert.equal(eventTimes(path, event()), "agree");
  });

  it("agree when the id was made in the next second, as a write that crosses one makes it", () => {
    assert.equal(
      eventTimes(
        path,
        event({ at: "2026-12-28T14:27:16Z" }).replace(/at: .*/, "at: 2026-12-28T14:27:16Z"),
      ),
      "disagree: the file name's time and `at`",
    );
    const next = path.replace("142717", "142716");
    assert.equal(eventTimes(next, event({ at: "2026-12-28T14:27:16Z" })), "agree");
  });

  it("disagree when `at` is an hour late, the stamp is another second, or the end of the id differs", () => {
    assert.match(
      eventTimes(path, event({ at: "2026-12-28T15:27:17Z" })),
      /^disagree: the file name's time and `at`; the event id's time and `at`$/,
    );
    assert.match(
      eventTimes(path.replace("142717", "142718"), event()),
      /^disagree: the file name's time and `at`$/,
    );
    assert.match(
      eventTimes(path.replace("nqqz", "abcd"), event()),
      /^disagree: the file name's end and the event id$/,
    );
  });

  it("says nothing about a file that isn't an event", () => {
    assert.equal(eventTimes("docs/issues/items/a.md", "# a"), null);
    assert.equal(eventTimes(path, "no fields\n"), null);
  });
});

describe("the document of an observation", () => {
  const facts = { iso: new Set(), stamp: new Set(), ulid: new Set(), subject: new Set(), text: "" };
  const now = Date.parse(AT);
  const norm = (subjects) =>
    createNormaliser({
      facts,
      freshObjects: new Map(),
      freshSubjects: subjects,
      texts: [],
      paths: [],
      versions: {},
      window: { from: now - 5000, to: now + 5000 },
    });
  const raw = (files) => ({
    steps: [{ code: 0, signal: null, stdout: "", stderr: "", label: "x" }],
    commits: [],
    staged: [],
    indexFlags: [],
    files,
  });
  const file = (path) => ({ path, status: "A", type: "dir", mode: "0755" });

  it("lists two new directories in the order that the output numbered their ids, not in the order of the ids", () => {
    const steps = [
      {
        code: 0,
        signal: null,
        stdout: "opened zk3m9x2q\nopened p8w2v4nd\n",
        stderr: "",
        label: "x",
      },
    ];
    for (const [a, b] of [
      ["zk3m9x2q", "p8w2v4nd"],
      ["p8w2v4nd", "zk3m9x2q"],
    ]) {
      const files = [file(`docs/events/${a}`), file(`docs/events/${b}`)];
      const text = render(segments({ ...raw(files), steps }, norm(["zk3m9x2q", "p8w2v4nd"])));
      assert.match(text, /docs\/events\/<id1>\nA 0755 docs\/events\/<id2>/);
    }
  });

  it("says that an added event's times agree or not", () => {
    const f = {
      path: "docs/issues/events/aaaaaaaa/20261228T142717Z-nqqz-opened.yaml",
      status: "A",
      type: "file",
      mode: "0644",
      text: event(),
    };
    assert.match(render(segments(raw([f]), norm([]))), /event times agree/);
    const late = { ...f, text: event({ at: "2026-12-28T15:27:17Z" }) };
    assert.match(render(segments(raw([late]), norm([]))), /event times disagree/);
  });

  it("names the parts, so an allowed difference can say which one it is for", () => {
    const parts = segments(raw([]), norm([])).map((s) => s.part);
    assert.deepEqual(
      [...new Set(parts)],
      ["exit", "stdout", "stderr", "staged", "flags", "changes"],
    );
  });

  it("shows the flags on the index and a directory's mode", () => {
    const text = render(
      segments(
        {
          ...raw([{ path: "d", status: "M", type: "dir", mode: "0700" }]),
          indexFlags: ["h README.md"],
        },
        norm([]),
      ),
    );
    assert.match(text, /--- index flags\nh README.md/);
    assert.match(text, /M 0700 d/);
  });
});

describe("eventOrder", () => {
  const file = (path, text) => ({ path, status: "A", type: "file", text });
  const ev = (type, id, at, body = "") =>
    `id: ${id}\nsubject: s\ntype: ${type}\nat: ${at}\n${body}`;
  const T = "2026-01-01T00:00:00Z";
  it("is null when no order can differ", () => {
    assert.equal(
      eventOrder([file("d/events/s/20260101T000000Z-aaaa-opened.yaml", ev("opened", "A", T))]),
      null,
    );
  });
  it("tells another order from other events", () => {
    const one = (tailA, tailB, x = "x") =>
      eventOrder([
        file(`d/events/s/20260101T000000Z-${tailA}-started.yaml`, ev("started", "01A", T)),
        file(`d/events/s/20260101T000000Z-${tailB}-assigned.yaml`, ev("assigned", "01B", T, x)),
      ]);
    assert.notEqual(one("aaaa", "bbbb").key, one("bbbb", "aaaa").key);
    assert.equal(one("aaaa", "bbbb").sorted, one("bbbb", "aaaa").sorted);
    assert.notEqual(one("aaaa", "bbbb").sorted, one("bbbb", "aaaa", "y").sorted);
  });
  it("sees the order of new records by their ids, and not their seconds alone", () => {
    const two = (a, b, atB) =>
      eventOrder([
        file(
          `d/events/${a}/20260101T000000Z-aaaa-proposed.yaml`,
          ev("proposed", "01A", T, "title: one"),
        ),
        file(
          `d/events/${b}/20260101T000000Z-bbbb-proposed.yaml`,
          ev("proposed", "01B", atB, "title: two"),
        ),
      ]);
    assert.notEqual(two("p", "q", T).key, two("q", "p", T).key);
    assert.equal(
      two("p", "q", "2026-01-01T00:00:01Z").key,
      two("q", "p", "2026-01-01T00:00:01Z").key,
    );
  });
});

describe("observation: a new id that is also a word of the output", () => {
  /** A run that wrote one event of `subject` and printed `stdout`. */
  const runOf = (subject, stdout) => ({
    steps: [{ stdout, stderr: "" }],
    commits: [],
    staged: [],
    indexFlags: [],
    files: [{ path: `repo/docs/adr/events/${subject}/e.yaml`, text: `subject: ${subject}\n` }],
  });
  const known = new Set(["4s4rssx2"]);

  it("finds the side whose new id is a word that the other side printed", () => {
    const word = runOf("accepted", "ADR-0001  4s4rssx2  accepted    Use PostgreSQL\n");
    const plain = runOf("k3m9x2qz", "ADR-0001  4s4rssx2  accepted    Use PostgreSQL\n");
    assert.deepEqual(wordLikeIds(word, plain, known), ["accepted"]);
    assert.deepEqual(wordLikeIds(plain, word, known), []);
  });

  it("leaves a new id that the other side doesn't print as a word, and the ids the repository had", () => {
    const a = runOf("rejected", "opened ?1\n");
    const b = runOf("k3m9x2qz", "opened ?1, not accepted\n");
    assert.deepEqual(wordLikeIds(a, b, known), []);
    assert.deepEqual(wordLikeIds(runOf("4s4rssx2", ""), b, known), []);
  });
});
