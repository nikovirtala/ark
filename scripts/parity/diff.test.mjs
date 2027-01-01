import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyAllowed, checkAllowed, entryText, suggestAllowed } from "./allowed.mjs";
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
    part: "stdout",
    baseline: "closed ?1",
    candidate: "Closed ?1",
    requirement: "ARK-99",
    reason: "A test",
  };
  const seg = (part, text, name = "") => ({ part, name, step: 0, text });
  const ctx = { command: "issues close", repo: "fixture", line: "issues close 1" };
  const apply = (e, a, b, c = ctx) => applyAllowed([e], c, a, b);

  it("lists in the repository the quoted ?-number of the hint to unlink a parent (ARK-49), and the one registration of the hooks (ARK-41, ARK-42, ARK-45)", async () => {
    const { ALLOWED_DIFFERENCES } = await import("./allowed.mjs");
    assert.deepEqual(
      ALLOWED_DIFFERENCES.slice(0, 2).map((e) => [e.command, e.part, e.requirement]),
      [
        ["issues link", "stderr", "ARK-49"],
        ["issues link", "stdout", "ARK-49"],
      ],
    );
    const rest = ALLOWED_DIFFERENCES.slice(2);
    assert.deepEqual([...new Set(rest.map((e) => e.requirement))].sort(), [
      "ARK-41",
      "ARK-42",
      "ARK-45",
    ]);
    // Each is about the hooks: of a hooks command, or of what the hooks write or print anywhere.
    for (const e of rest) {
      assert.ok(
        ["*", "adr hooks", "issues hooks"].includes(e.command),
        `${e.command}: ${e.baseline}`,
      );
    }
  });

  it("replaces the two texts by one marker in the matching part of the matching command", () => {
    const hit = apply(entry, [seg("stdout", "x closed ?1")], [seg("stdout", "x Closed ?1")]);
    assert.equal(hit.baseline[0].text, hit.candidate[0].text);
    assert.deepEqual(hit.used, [0]);
    const other = apply(entry, [seg("stdout", "x closed ?1")], [seg("stdout", "x Closed ?1")], {
      ...ctx,
      command: "issues start",
    });
    assert.notEqual(other.baseline[0].text, other.candidate[0].text);
    assert.deepEqual(other.used, []);
  });

  it("doesn't hide the same change in another part: stderr, or a written file", () => {
    const a = [
      seg("stdout", "closed ?1"),
      seg("stderr", "closed ?1"),
      seg("file", "closed ?1", "worktree:docs/x.md"),
    ];
    const b = [
      seg("stdout", "Closed ?1"),
      seg("stderr", "Closed ?1"),
      seg("file", "Closed ?1", "worktree:docs/x.md"),
    ];
    const r = apply(entry, a, b);
    assert.equal(r.baseline[0].text, r.candidate[0].text);
    assert.notEqual(r.baseline[1].text, r.candidate[1].text);
    assert.notEqual(r.baseline[2].text, r.candidate[2].text);
  });

  it("can name a file, and the arguments", () => {
    const a = [
      seg("file", "closed ?1", "worktree:docs/a.md"),
      seg("file", "closed ?1", "worktree:docs/b.md"),
    ];
    const b = [
      seg("file", "Closed ?1", "worktree:docs/a.md"),
      seg("file", "Closed ?1", "worktree:docs/b.md"),
    ];
    const r = apply({ ...entry, part: "file", file: "docs/a.md" }, a, b);
    assert.equal(r.baseline[0].text, r.candidate[0].text);
    assert.notEqual(r.baseline[1].text, r.candidate[1].text);
    assert.deepEqual(
      apply(
        { ...entry, args: "--json" },
        [seg("stdout", "closed ?1")],
        [seg("stdout", "Closed ?1")],
      ).used,
      [],
    );
  });

  it("doesn't hide a different change next to the allowed one", () => {
    const r = apply(
      entry,
      [seg("stdout", "closed ?1\nexit 0")],
      [seg("stdout", "Closed ?1\nexit 1")],
    );
    assert.notEqual(r.baseline[0].text, r.candidate[0].text);
  });

  it("needs the text on both sides", () => {
    assert.deepEqual(
      apply(entry, [seg("stdout", "closed ?1")], [seg("stdout", "closed ?1")]).used,
      [],
    );
  });

  it("limits an entry to its repository", () => {
    assert.deepEqual(
      apply({ ...entry, repo: "ark" }, [seg("stdout", "closed ?1")], [seg("stdout", "Closed ?1")])
        .used,
      [],
    );
  });

  it("is an error when an entry matches nothing, has no requirement id, part or reason", () => {
    assert.equal(checkAllowed([entry], new Set([0])).length, 0);
    assert.match(checkAllowed([entry], new Set()).join("\n"), /matches nothing/);
    assert.match(
      checkAllowed([{ ...entry, requirement: "x" }], new Set([0])).join("\n"),
      /not a requirement id/,
    );
    assert.match(checkAllowed([{ ...entry, reason: "" }], new Set([0])).join("\n"), /no reason/);
    assert.match(
      checkAllowed([{ ...entry, part: "everything" }], new Set([0])).join("\n"),
      /part "everything"/,
    );
    assert.match(checkAllowed([{ ...entry, part: undefined }], new Set([0])).join("\n"), /no part/);
  });
});

describe("the entry that a report suggests", () => {
  const seg = (part, text, name = "") => ({ part, name, step: 0, text });
  it("names each part that differs, with the first line of each side that the other lacks", () => {
    const a = [
      seg("exit", "exit 2"),
      seg("stderr", "--- stderr\n| adr: error: unknown decision x"),
      seg("file", "A 0644 d\n| one", "worktree:d"),
    ];
    const b = [
      seg("exit", "exit 2"),
      seg("stderr", "--- stderr\n| adr: error: unknown decisions x"),
      seg("file", "A 0644 d\n| two", "worktree:d"),
    ];
    const s = suggestAllowed({ command: "adr show", line: "adr show x" }, a, b);
    assert.deepEqual(
      s.map((e) => [e.part, e.file, e.baseline, e.candidate]),
      [
        ["stderr", undefined, "adr: error: unknown decision x", "adr: error: unknown decisions x"],
        ["file", "d", "one", "two"],
      ],
    );
    assert.match(
      entryText(s[0]),
      /^\{\n {2}command: "adr show",\n {2}part: "stderr",[\s\S]*requirement: "ARK-\?",\n {2}reason: "",\n\},$/,
    );
  });

  it("allows the difference once it has a requirement and a reason", () => {
    const a = [seg("stderr", "--- stderr\n| adr: error: unknown decision x")];
    const b = [seg("stderr", "--- stderr\n| adr: error: unknown decisions x")];
    const [e] = suggestAllowed({ command: "adr show", line: "adr show x" }, a, b);
    const r = applyAllowed(
      [{ ...e, requirement: "ARK-9", reason: "A design asks for it." }],
      { command: "adr show", repo: "fixture", line: "adr show x" },
      a,
      b,
    );
    assert.equal(r.baseline[0].text, r.candidate[0].text);
    assert.deepEqual(
      checkAllowed(
        [{ ...e, requirement: "ARK-9", reason: "A design asks for it." }],
        new Set(r.used),
      ),
      [],
    );
  });
});
