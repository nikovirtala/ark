import { adrKind } from "@nikovirtala/adr/kind";
import {
  compileKind,
  type EventEnvelope,
  foldLog,
  formatAt,
  type KindLog,
  loadLog,
  MemoryTree,
  type RelationSource,
  resolveRelations,
} from "@nikovirtala/ledger";
import { logFixtureFiles, TEST_HUMAN } from "@nikovirtala/ledger/testing";
import { describe, expect, it } from "vitest";
import { issueKind } from "../kind.js";
import { issueEvent, issueFiles, opened } from "../test-support/events.js";

// ADR-0035: a link's prefix is a source of the starting kind's config, or `adr` or `plan`, which
// name a kind of the repository and which no source may take. So `issues` is a source's name
// (adr 0.12 allows a source named `issues`), and `adr` is the decision log, from both kinds.

const id = (n: number) => `t${String(n).padStart(7, "0")}`;
const [I1, X, D1, D2] = [id(1), id(2), id(21), id(22)];

function decisionFiles(): Record<string, string> {
  let n = 0;
  const event = (subject: string, type: string, data: Record<string, unknown>): EventEnvelope => ({
    envelope: "ledger/v1",
    kind: adrKind.name,
    schema: adrKind.schema,
    id: `01KDVDNA0000000000000000${String(++n).padStart(2, "0")}`,
    subject,
    type,
    at: formatAt(Date.parse("2026-02-01T00:00:00Z") + n * 60_000),
    actor: TEST_HUMAN,
    data,
  });
  const proposed = (title: string) => ({ title, template: "nygard", template_version: 1 });
  const hash = { body_sha256: "a".repeat(64) };
  const linked = (to: string) => ({ to, rel: "relates-to" });
  return logFixtureFiles({
    layout: adrKind.layoutAt("docs/adr"),
    subjects: [
      {
        id: D1,
        events: [
          event(D1, "proposed", proposed("First")),
          event(D1, "accepted", hash),
          event(D1, "linked", linked(`adr:${D2}`)),
          event(D1, "linked", linked(`issues:${X}`)),
        ],
      },
      { id: D2, events: [event(D2, "proposed", proposed("Second")), event(D2, "accepted", hash)] },
    ],
  });
}

async function logs(): Promise<KindLog[]> {
  const files = {
    ...issueFiles([
      {
        id: I1,
        events: [
          opened(I1),
          issueEvent(I1, "linked", { data: { to: `issues:${X}`, rel: "depends-on" } }),
          issueEvent(I1, "linked", { data: { to: `adr:${D1}`, rel: "implements" } }),
        ],
      },
    ]),
    ...decisionFiles(),
  };
  const tree = new MemoryTree(files);
  return [
    {
      kind: issueKind,
      log: foldLog(
        issueKind,
        await loadLog(tree, {
          kind: compileKind(issueKind),
          layout: issueKind.layoutAt("docs/issues"),
        }),
      ),
    },
    {
      kind: adrKind,
      log: foldLog(
        adrKind,
        await loadLog(tree, { kind: compileKind(adrKind), layout: adrKind.layoutAt("docs/adr") }),
      ),
    },
  ];
}

const source = (kind: string): ReadonlyMap<string, RelationSource> =>
  new Map([
    [
      "issues",
      {
        kind,
        subjects: new Map([[X, { status: "open", display: "?7", title: "There", effective: X }]]),
      },
    ],
  ]);

describe("the prefix issues", () => {
  it("is a source's name, read from an issue", async () => {
    const g = resolveRelations({ logs: await logs(), sources: source("issues") });
    expect(g.forward("issues", I1)[0]?.target).toMatchObject({
      status: "found",
      end: { kind: "issues", source: "issues", id: X, display: "?7" },
    });
    expect(g.problems.filter((p) => p.from.kind === "issues")).toEqual([]);
  });

  it("is a source's name, read from a decision", async () => {
    const g = resolveRelations({ logs: await logs(), sources: source("adr") });
    expect(g.forward("adr", D1).map((l) => l.target.status)).toEqual(["found", "found"]);
    expect(g.forward("adr", D1)[1]?.target).toMatchObject({ end: { source: "issues", id: X } });
    expect(g.problems.filter((p) => p.from.kind === "adr")).toEqual([]);
  });

  it("is an unknown source without one, from both kinds", async () => {
    const g = resolveRelations({ logs: await logs(), sources: new Map() });
    expect(g.forward("issues", I1)[0]?.target).toEqual({
      status: "unknown-source",
      source: "issues",
      id: X,
    });
    expect(g.forward("adr", D1)[1]?.target).toEqual({
      status: "unknown-source",
      source: "issues",
      id: X,
    });
    expect(g.problems.map((p) => [p.code, p.from.kind])).toEqual([
      ["unknown-source", "adr"],
      ["unknown-source", "issues"],
    ]);
  });
});

describe("the prefix adr", () => {
  it("names the repository's own decision log, from both kinds", async () => {
    const g = resolveRelations({ logs: await logs(), sources: new Map() });
    expect(g.forward("issues", I1)[1]?.target).toMatchObject({
      status: "found",
      end: { kind: "adr", source: null, id: D1, state: "accepted" },
    });
    expect(g.forward("adr", D1)[0]?.target).toMatchObject({
      status: "found",
      end: { kind: "adr", source: null, id: D2 },
    });
    expect(g.backward("adr", D2).map((l) => [l.from.kind, l.from.id])).toEqual([["adr", D1]]);
  });
});
