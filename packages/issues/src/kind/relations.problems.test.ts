import { adrKind } from "@nikovirtala/adr/kind";
import {
  compileKind,
  type EventEnvelope,
  type ForeignSubject,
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
import { DEFAULT_ISSUE_OPTIONS, issueKind, type SourceLog } from "../kind.js";
import { issueEvent, issueFiles, opened } from "../test-support/events.js";

// What `relate` reports about a link, and what ledger reports about it, as the same keys: the
// finding's rule is the problem's code, the subject and the event are the same.
const RULES: Readonly<Record<string, string>> = {
  "issue/reference-missing": "missing",
  "issue/unknown-source": "unknown-source",
  "issue/target-kind": "wrong-kind",
  "issue/multiple-parents": "too-many",
};
const CODES: Readonly<Record<string, string>> = {
  "missing-target": "missing",
  "unfolded-target": "missing",
  "unknown-source": "unknown-source",
  "wrong-kind": "wrong-kind",
  "too-many": "too-many",
};

const id = (n: number) => `t${String(n).padStart(7, "0")}`;
const [I1, I2, I3, I4, I5] = [id(1), id(2), id(3), id(4), id(5)];
const [D1, D2] = [id(21), id(22)];
const [PLATFORM_ISSUE, GOV_DECISION] = [id(31), id(32)];

const link = (subject: string, to: string, rel: string) =>
  issueEvent(subject, "linked", { data: { to, rel } });

/** The decisions: D1 accepted, then superseded by D2, which is accepted. */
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
  return logFixtureFiles({
    layout: adrKind.layoutAt("docs/adr"),
    subjects: [
      {
        id: D1,
        events: [
          event(D1, "proposed", proposed("First")),
          event(D1, "accepted", hash),
          event(D1, "superseded", { by: D2 }),
        ],
      },
      { id: D2, events: [event(D2, "proposed", proposed("Second")), event(D2, "accepted", hash)] },
    ],
  });
}

const issueSpecs = () => [
  {
    id: I1,
    events: [
      opened(I1),
      link(I1, id(90), "depends-on"), // missing
      link(I1, `nowhere:${id(91)}`, "depends-on"), // unknown source
      link(I1, `platform:${id(92)}`, "depends-on"), // not in the source
      link(I1, I2, "implements"), // an issue, where a decision is needed
      link(I1, `adr:${id(93)}`, "implements"), // not in the decision log
      link(I1, `adr:${D1}`, "implements"), // found: only a warning about its status
      link(I1, `platform:${PLATFORM_ISSUE}`, "part-of"),
      link(I1, I2, "part-of"), // a second parent
    ],
  },
  { id: I2, events: [opened(I2)] },
  {
    id: I3,
    events: [
      opened(I3),
      issueEvent(I3, "closed", { data: { resolution: "duplicate", of: id(94) }, reason: "same" }),
    ],
  },
  {
    id: I4,
    events: [
      opened(I4),
      link(I4, `gov:${GOV_DECISION}`, "depends-on"), // a decision, where an issue is needed
      link(I4, `adr:${D2}`, "part-of"), // the same, in this repository's decisions
      link(I4, `platform:${PLATFORM_ISSUE}`, "implements"), // an issue, where a decision is needed
    ],
  },
  { id: I5, events: [opened(I5), link(I5, I2, "depends-on"), link(I5, I3, "relates-to")] },
];

const foreign = (id: string, status: string): [string, ForeignSubject] => [
  id,
  { status, display: id, title: id, effective: id },
];

describe("what is wrong with a link", () => {
  async function both(o: { readonly decisions: boolean }) {
    const files = {
      ...issueFiles(issueSpecs()),
      ...(o.decisions ? decisionFiles() : {}),
    };
    const tree = new MemoryTree(files);
    const issueLog = foldLog(
      issueKind,
      await loadLog(tree, {
        kind: compileKind(issueKind),
        layout: issueKind.layoutAt("docs/issues"),
      }),
    );
    const adrLog = foldLog(
      adrKind,
      await loadLog(tree, { kind: compileKind(adrKind), layout: adrKind.layoutAt("docs/adr") }),
    );
    const platform = new Map([foreign(PLATFORM_ISSUE, "open")]);
    const gov = new Map([foreign(GOV_DECISION, "accepted")]);

    // What issues' `relate` reads: the sources by name, the decision log among them.
    const decisionSubjects = new Map(
      [...adrLog.subjects.keys()].map((d) => [d, { ...foreign(d, "accepted")[1] }]),
    );
    const sources = new Map<string, SourceLog>([
      ["platform", { kind: "issues", local: false, subjects: platform }],
      ["gov", { kind: "adr", local: false, subjects: gov }],
      ...(o.decisions
        ? [["adr", { kind: "adr", local: true, subjects: decisionSubjects }] as const]
        : []),
    ]);
    const findings = (issueKind.def.relate?.(issueLog, { ...DEFAULT_ISSUE_OPTIONS, sources }) ?? [])
      .filter((f) => RULES[f.rule] !== undefined)
      .map((f) => `${RULES[f.rule]}|${f.subject}|${f.event}`);

    // What ledger reads: the same sources, and the decision log as a kind of the repository.
    const logs: KindLog[] = [
      { kind: issueKind, log: issueLog },
      ...(o.decisions ? [{ kind: adrKind, log: adrLog }] : []),
    ];
    const graph = resolveRelations({
      logs,
      sources: new Map<string, RelationSource>([
        ["platform", { kind: "issues", subjects: platform }],
        ["gov", { kind: "adr", subjects: gov }],
      ]),
    });
    // A decision log that the repository doesn't have: issues has always called a link into it an
    // unknown source, whatever the relation. ledger says the target isn't here, and adds a wrong
    // kind where the relation doesn't name decisions; the kind maps the link by its target.
    const notHere = (l: { target: { status: string; kind?: string | null } }) =>
      l.target.status === "not-here" && l.target.kind === "adr";
    const absent = [I1, I2, I3, I4, I5].flatMap((who) =>
      graph
        .forward("issues", who)
        .filter(notHere)
        .map((l) => ({ code: "unknown-source", who, event: l.event })),
    );
    const problems = graph.problems
      .filter(
        (p) =>
          !graph.forward(p.from.kind, p.from.id).some((l) => l.event === p.event && notHere(l)),
      )
      .map((p) => ({ code: CODES[p.code], who: p.from.id, event: p.event }));
    const key = (p: { code: string | undefined; who: string; event: string }) =>
      `${p.code}|${p.who}|${p.event}`;
    return { findings, problems: [...problems, ...absent].map(key), graph };
  }

  it("is what issues' own checks report, with a decision log", async () => {
    const { findings, problems, graph } = await both({ decisions: true });
    expect(findings.length).toBeGreaterThan(6);
    expect(problems.sort()).toEqual(findings.sort());
    // Each of the four kinds of problem is among them.
    expect(new Set(graph.problems.map((p) => p.code))).toEqual(
      new Set(["missing-target", "unknown-source", "wrong-kind", "too-many"]),
    );
  });

  it("is what issues' own checks report, without one", async () => {
    const { findings, problems } = await both({ decisions: false });
    expect(findings.length).toBeGreaterThan(6);
    expect(problems.sort()).toEqual(findings.sort());
  });

  it("gives, for a decision that was replaced, what issues' warning needs", async () => {
    const { graph } = await both({ decisions: true });
    const [onD1] = graph.forward("issues", I1).filter((l) => l.to === `adr:${D1}`);
    expect(onD1?.target).toMatchObject({
      status: "found",
      end: { kind: "adr", id: D1, state: "superseded", standIn: { chain: [D2], ended: "record" } },
    });
    expect(graph.end("adr", D2)).toMatchObject({ state: "accepted", standIn: null });
  });

  it("is, for a link to the issue itself, only a `self` problem that relate leaves out", async () => {
    const tree = new MemoryTree(
      issueFiles([
        {
          id: I1,
          events: [
            opened(I1),
            link(I1, I1, "depends-on"),
            link(I1, I1, "part-of"),
            link(I1, I1, "implements"),
          ],
        },
      ]),
    );
    const log = foldLog(
      issueKind,
      await loadLog(tree, {
        kind: compileKind(issueKind),
        layout: issueKind.layoutAt("docs/issues"),
      }),
    );
    const findings = (
      issueKind.def.relate?.(log, { ...DEFAULT_ISSUE_OPTIONS, sources: new Map() }) ?? []
    )
      .filter((f) => f.subject === I1)
      .map((f) => f.rule);
    // issues skips a local link to the issue itself, whatever the relation; its invariants report it.
    expect(findings).toEqual([]);
    const graph = resolveRelations({ logs: [{ kind: issueKind, log }], sources: new Map() });
    expect(graph.problems.map((p) => [p.code, p.rel])).toEqual([
      ["self", "depends-on"],
      ["self", "part-of"],
      ["self", "implements"],
    ]);
  });
});
