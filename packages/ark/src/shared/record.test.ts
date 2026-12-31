import type { LinkEnd, LinkTarget, RelationGraph, ResolvedLink } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { linksText, recordLinks, recordText, relationWords } from "./record.js";

// The projection of ledger's links into `ark-record/v1`, on a graph made by hand, so each way a
// link's other end can be (or not be) found is covered without a repository.

const end = (over: Partial<LinkEnd> & { id: string }): LinkEnd => ({
  kind: "issues",
  source: null,
  display: over.id,
  title: `Title of ${over.id}`,
  state: "open",
  resolution: null,
  standIn: null,
  ...over,
});

const link = (
  from: string,
  rel: string,
  to: string,
  target: LinkTarget,
  keeps: Record<string, unknown> = {},
): ResolvedLink => ({
  from: { kind: "issues", id: from },
  rel,
  to,
  keeps,
  ignored: [],
  event: "e",
  target,
});

function graphOf(
  forward: ResolvedLink[],
  backward: ResolvedLink[],
  ends: LinkEnd[],
): RelationGraph {
  return {
    forward: () => forward,
    backward: () => backward,
    end: (kind, id) => ends.find((e) => e.kind === kind && e.id === id) ?? null,
    standInEnd: (e) =>
      e.id === "old" ? end({ id: "new", display: "N-2", state: "accepted" }) : null,
    problems: [],
  };
}

describe("recordLinks", () => {
  it("shows each way a target can be missing, with what the link states and nothing it can't know", () => {
    const g = graphOf(
      [
        link("a", "part-of", "x", { status: "missing", kind: "issues", source: null, id: "x" }),
        link("a", "part-of", "y", { status: "unfolded", kind: "issues", id: "y" }),
        link("a", "relates-to", "s:z", { status: "unread", kind: "issues", source: "s", id: "z" }),
        link("a", "relates-to", "q:z", { status: "unread", kind: null, source: "q", id: "z" }),
        link("a", "relates-to", "plan:p", { status: "not-here", kind: "plan", id: "p" }),
        link("a", "relates-to", "w:z", { status: "unknown-source", source: "w", id: "z" }),
        link("a", "relates-to", "s:m", { status: "missing", kind: "issues", source: "s", id: "m" }),
      ],
      [],
      [],
    );
    const nothing = { display: null, title: null, state: null, resolution: null };
    expect(recordLinks(g, "issues", "a").map(({ keeps: _, ...l }) => l)).toEqual([
      {
        direction: "forward",
        relation: "part-of",
        status: "missing",
        kind: "issues",
        source: null,
        id: "x",
        ...nothing,
      },
      {
        direction: "forward",
        relation: "part-of",
        status: "unfolded",
        kind: "issues",
        source: null,
        id: "y",
        ...nothing,
      },
      {
        direction: "forward",
        relation: "relates-to",
        status: "unread",
        kind: "issues",
        source: "s",
        id: "z",
        ...nothing,
      },
      {
        direction: "forward",
        relation: "relates-to",
        status: "unread",
        kind: null,
        source: "q",
        id: "z",
        ...nothing,
      },
      {
        direction: "forward",
        relation: "relates-to",
        status: "not-here",
        kind: "plan",
        id: "p",
        source: null,
        ...nothing,
      },
      {
        direction: "forward",
        relation: "relates-to",
        status: "unknown-source",
        kind: null,
        source: "w",
        id: "z",
        ...nothing,
      },
      {
        direction: "forward",
        relation: "relates-to",
        status: "missing",
        kind: "issues",
        source: "s",
        id: "m",
        ...nothing,
      },
    ]);
  });

  it("keeps what a link keeps, names a record of another source, and the record that stands for the end", () => {
    const foreign = end({ id: "f", kind: "adr", source: "other", display: "ADR-0009" });
    const old = end({ id: "old", kind: "adr", display: "ADR-0001", state: "superseded" });
    const g = graphOf(
      [
        link("a", "part-of", "plan:p", { status: "found", end: foreign }, { phase: "2" }),
        link("a", "implements", "old", { status: "found", end: old }),
      ],
      [],
      [],
    );
    const [first, second] = recordLinks(g, "issues", "a");
    expect(first).toMatchObject({ kind: "adr", source: "other", id: "f", keeps: { phase: "2" } });
    expect(first).not.toHaveProperty("stand_in");
    expect(second).toMatchObject({
      id: "old",
      state: "superseded",
      stand_in: { kind: "issues", id: "new", display: "N-2", state: "accepted", source: null },
    });
  });

  it("names a kind as people type it, not as its log is named", () => {
    const g = graphOf(
      [link("a", "implements", "d", { status: "found", end: end({ id: "d", kind: "decisions" }) })],
      [],
      [],
    );
    expect(recordLinks(g, "issues", "a", (n) => (n === "decisions" ? "adr" : n))[0]).toMatchObject({
      kind: "adr",
    });
  });

  it("lists links toward the record after its own, by relation then display with numbers in order", () => {
    const make = (from: string, rel: string) =>
      link(from, rel, "a", { status: "found", end: end({ id: "a" }) });
    const ends = ["?10", "?9", "?2"].map((d) => end({ id: `id-${d}`, display: d }));
    const g = graphOf(
      [link("a", "part-of", "p", { status: "found", end: end({ id: "p" }) })],
      [make("id-?10", "implements"), make("id-?9", "implements"), make("id-?2", "depends-on")],
      ends,
    );
    expect(recordLinks(g, "issues", "a").map((l) => [l.direction, l.relation, l.display])).toEqual([
      ["forward", "part-of", "p"],
      ["backward", "depends-on", "?2"],
      ["backward", "implements", "?9"],
      ["backward", "implements", "?10"],
    ]);
  });

  it("shows a backward link whose start isn't folded by its id alone", () => {
    const g = graphOf(
      [],
      [
        link("lost", "implements", "a", {
          status: "missing",
          kind: "issues",
          source: null,
          id: "a",
        }),
      ],
      [],
    );
    expect(recordLinks(g, "issues", "a")).toEqual([
      expect.objectContaining({
        direction: "backward",
        status: "unfolded",
        id: "lost",
        display: null,
      }),
    ]);
  });
});

describe("the text of links", () => {
  const found = (over: Record<string, unknown>) =>
    ({
      direction: "forward",
      relation: "implements",
      keeps: {},
      status: "found",
      kind: "adr",
      source: null,
      id: "i",
      display: "ADR-0001",
      title: "Title",
      state: "accepted",
      resolution: null,
      ...over,
    }) as Parameters<typeof relationWords>[0];

  it("reads a link toward the record as its relation, and one that ends there the other way round", () => {
    expect(relationWords(found({}))).toBe("implements");
    expect(relationWords(found({ direction: "backward" }))).toBe("implemented by");
    expect(relationWords(found({ direction: "backward", relation: "tasks-of" }))).toBe(
      "tasks-of (incoming)",
    );
  });

  it("shows the resolution, what a link keeps, the stand-in, and why an end can't be shown", () => {
    const text = linksText([
      found({ relation: "part-of", state: "closed", resolution: "done", keeps: { phase: "2" } }),
      found({
        relation: "relates-to",
        stand_in: {
          kind: "adr",
          source: null,
          id: "n",
          display: "ADR-0002",
          title: "T",
          state: "accepted",
          resolution: null,
        },
      }),
      found({
        relation: "depends-on",
        status: "missing",
        display: null,
        id: "gone",
        state: null,
        title: null,
      }),
      found({
        relation: "depends-on",
        source: "s",
        status: "unread",
        display: null,
        id: "z",
        state: null,
        title: null,
      }),
    ]);
    expect(text).toBe(
      [
        "Links:",
        "  part-of     ADR-0001 Title (closed, done) [phase 2]",
        "  relates-to  ADR-0001 Title (accepted) → ADR-0002 (accepted)",
        "  depends-on  gone (missing)",
        "  depends-on  s:z (unread)",
        "",
      ].join("\n"),
    );
  });

  it("reads a fact that both records state once, whichever record shown", () => {
    const forward = found({ relation: "superseded-by", display: "ADR-0036", title: "New" });
    const backward = found({
      direction: "backward",
      relation: "supersedes",
      display: "ADR-0036",
      title: "New",
    });
    expect(linksText([forward, backward])).toBe(
      "Links:\n  superseded-by  ADR-0036 New (accepted)\n",
    );
    const a = found({ relation: "supersedes", display: "ADR-0006", title: "Old" });
    const b = found({
      direction: "backward",
      relation: "superseded-by",
      display: "ADR-0006",
      title: "Old",
    });
    expect(linksText([a, b])).toBe("Links:\n  supersedes  ADR-0006 Old (accepted)\n");
    // Another record's link of the same kind is another fact.
    expect(
      linksText([forward, { ...backward, id: "other", display: "ADR-0037" }]).split("\n"),
    ).toHaveLength(4);
  });

  it("points at a stand-in unless it is the record shown", () => {
    const standIn = (id: string, display: string) => ({
      kind: "adr",
      source: null,
      id,
      display,
      title: "T",
      state: "accepted",
      resolution: null,
    });
    // C supersedes B, which an earlier A was superseded by: from C, A's stand-in is C itself.
    const self = found({ relation: "supersedes", display: "A", stand_in: standIn("c", "C") });
    expect(linksText([self], { kind: "adr", id: "c" })).toBe(
      "Links:\n  supersedes  A Title (accepted)\n",
    );
    // Shown from B, the same link still says that C stands for A.
    const third = linksText([self], { kind: "adr", id: "b" });
    expect(third).toBe("Links:\n  supersedes  A Title (accepted) → C (accepted)\n");
    expect(linksText([self])).toBe(third);
    // A record of another kind or a source with the same id isn't the record shown.
    expect(linksText([self], { kind: "issues", id: "c" })).toContain("→ C");
    const foreign = found({
      relation: "supersedes",
      stand_in: { ...standIn("c", "C"), source: "other" },
    });
    expect(linksText([foreign], { kind: "adr", id: "c" })).toContain("→ C");
    // The data keeps it either way.
    expect(self.stand_in).toEqual(standIn("c", "C"));
  });

  it("puts the links after the kind's text, which keeps its place at the top", () => {
    expect(recordText("HEAD\n\nbody", [])).toBe("HEAD\n\nbody\n");
    expect(recordText("HEAD\nbody\n", [found({})])).toBe(
      "HEAD\nbody\n\nLinks:\n  implements  ADR-0001 Title (accepted)\n",
    );
    expect(linksText([])).toBe("");
  });
});
