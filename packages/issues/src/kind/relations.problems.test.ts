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
import { decisionSources } from "../test-support/decisions.js";
import { foldFiles, issueEvent, issueFiles, opened } from "../test-support/events.js";

// What `relate` reports about each link, written out from the published issues 0.12.0 (which
// followed the links itself) on this log, and what ledger reports about them as problems: the
// finding's rule is the problem's code, the subject and the event are the same.
const CODES: Readonly<Record<string, string>> = {
  "issue/reference-missing": "missing-target",
  "issue/unknown-source": "unknown-source",
  "issue/target-kind": "wrong-kind",
  "issue/multiple-parents": "too-many",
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

/** [severity, rule, subject, message, related, the link or closing that the finding is about]. */
type Expected = readonly [string, string, string, string, readonly string[] | null, string];

const missing = (
  to: string,
  rel: string,
  related: string[] | null,
  event: string,
  where = "which is not in the log",
): Expected => ["error", "issue/reference-missing", I1, `${rel} ${to}, ${where}`, related, event];

// issues 0.12.0, with a decision log: D1 accepted and then superseded by D2, which is accepted.
const WITH_DECISIONS: readonly Expected[] = [
  missing(id(90), "depends-on", [id(90)], `depends-on ${id(90)}`),
  [
    "error",
    "issue/unknown-source",
    I1,
    `depends-on nowhere:${id(91)}: unknown source nowhere; add a [[sources]] entry named nowhere`,
    null,
    `depends-on nowhere:${id(91)}`,
  ],
  missing(
    `platform:${id(92)}`,
    "depends-on",
    null,
    `depends-on platform:${id(92)}`,
    "which is not in source platform",
  ),
  [
    "error",
    "issue/target-kind",
    I1,
    `implements ${I2}: implements needs a decision, and ${I2} is an issue`,
    [I2],
    `implements ${I2}`,
  ],
  missing(
    `adr:${id(93)}`,
    "implements",
    null,
    `implements adr:${id(93)}`,
    "which is not in source adr",
  ),
  [
    "warning",
    "issue/implements-unaccepted",
    I1,
    `implements adr:${D1}, which is superseded; the decision in force is adr:${D2}`,
    null,
    `implements adr:${D1}`,
  ],
  [
    "error",
    "issue/multiple-parents",
    I1,
    `part of more than one issue: platform:${PLATFORM_ISSUE}, ${I2}`,
    [I2],
    `part-of ${I2}`,
  ],
  [
    "error",
    "issue/reference-missing",
    I3,
    `duplicate of ${id(94)}, which is not in the log`,
    [id(94)],
    `closed duplicate of ${id(94)}`,
  ],
  [
    "error",
    "issue/target-kind",
    I4,
    `depends-on gov:${GOV_DECISION}: depends-on needs an issue, and gov:${GOV_DECISION} is a decision`,
    null,
    `depends-on gov:${GOV_DECISION}`,
  ],
  [
    "error",
    "issue/target-kind",
    I4,
    `part-of adr:${D2}: part-of needs an issue, and adr:${D2} is a decision`,
    null,
    `part-of adr:${D2}`,
  ],
  [
    "error",
    "issue/target-kind",
    I4,
    `implements platform:${PLATFORM_ISSUE}: implements needs a decision, and platform:${PLATFORM_ISSUE} is an issue`,
    null,
    `implements platform:${PLATFORM_ISSUE}`,
  ],
];

// issues 0.12.0 without one: every link into `adr:` is an unknown source, whatever the relation,
// and the decision that would have warned is as unknown as the rest.
const noLog = (to: string, rel: string, who: string, event: string): Expected => [
  "error",
  "issue/unknown-source",
  who,
  `${rel} ${to}: no decision log in this repository (docs/adr)`,
  null,
  event,
];
const [
  DEPENDS_90,
  NOWHERE,
  PLATFORM_92,
  IMPLEMENTS_ISSUE,
  ,
  PARENTS,
  DUPLICATE,
  GOV,
  ,
  PLATFORM_31,
] = WITH_DECISIONS.filter((e) => e[1] !== "issue/implements-unaccepted");
const WITHOUT_DECISIONS: readonly Expected[] = [
  ...[DEPENDS_90, NOWHERE, PLATFORM_92, IMPLEMENTS_ISSUE],
  noLog(`adr:${id(93)}`, "implements", I1, `implements adr:${id(93)}`),
  noLog(`adr:${D1}`, "implements", I1, `implements adr:${D1}`),
  ...[PARENTS, DUPLICATE, GOV],
  noLog(`adr:${D2}`, "part-of", I4, `part-of adr:${D2}`),
  PLATFORM_31,
] as Expected[];

describe("what is wrong with a link", () => {
  async function read(o: { readonly decisions: boolean }) {
    const specs = issueSpecs();
    const files = { ...issueFiles(specs), ...(o.decisions ? decisionFiles() : {}) };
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
    const sources = new Map<string, SourceLog>([
      ["platform", { kind: "issues", local: false, subjects: platform }],
      ["gov", { kind: "adr", local: false, subjects: gov }],
      ...(o.decisions
        ? [
            [
              "adr",
              await decisionSources({
                [D1]: { status: "superseded", by: D2 },
                [D2]: "accepted",
              }),
            ] as const,
          ]
        : []),
    ]);
    // The event of a link or a closing by what it says, for the column that names it.
    const names = new Map<string, string>();
    for (const spec of specs) {
      for (const e of spec.events) {
        if (e.type === "linked") names.set(e.id, `${e.data.rel} ${e.data.to}`);
        if (e.type === "closed") names.set(e.id, `closed duplicate of ${e.data.of}`);
      }
    }
    const findings = (issueKind.def.relate?.(issueLog, { ...DEFAULT_ISSUE_OPTIONS, sources }) ?? [])
      .filter((f) => CODES[f.rule] !== undefined || f.rule === "issue/implements-unaccepted")
      .map(
        (f): Expected => [
          f.severity,
          f.rule,
          f.subject,
          f.message,
          f.related ?? null,
          names.get(f.event ?? "") ?? `unknown event ${f.event}`,
        ],
      );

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
    return { findings, graph, names };
  }

  it("is what issues 0.12.0 reported, with a decision log", async () => {
    const { findings, graph, names } = await read({ decisions: true });
    expect(findings).toEqual(WITH_DECISIONS);
    // Each of the four kinds of problem is among them, on the links that 0.12.0 reported.
    expect(new Set(graph.problems.map((p) => p.code))).toEqual(
      new Set(["missing-target", "unknown-source", "wrong-kind", "too-many"]),
    );
    const reported = graph.problems
      .map((p) => [p.code, p.from.id, names.get(p.event)] as const)
      .sort();
    const expected = WITH_DECISIONS.filter((e) => CODES[e[1]] !== undefined)
      .map((e) => [CODES[e[1]], e[2], e[5]] as const)
      .sort();
    expect(reported).toEqual(expected);
  });

  it("is what issues 0.12.0 reported, without one", async () => {
    const { findings } = await read({ decisions: false });
    expect(findings).toEqual(WITHOUT_DECISIONS);
  });

  it("gives, for a decision that was replaced, what issues' warning needs", async () => {
    const { graph } = await read({ decisions: true });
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

  it("is reported in the order issues 0.12.0 checked: links, the duplicate, parents, open children", async () => {
    const [X, P1, P2, C, M, Y] = [id(41), id(42), id(43), id(44), id(95), id(96)];
    const log = await foldFiles(
      issueFiles([
        {
          id: X,
          events: [
            opened(X),
            link(X, Y, "depends-on"),
            link(X, P1, "part-of"),
            link(X, P2, "part-of"),
            issueEvent(X, "closed", { data: { resolution: "duplicate", of: M }, reason: "same" }),
          ],
        },
        { id: P1, events: [opened(P1)] },
        { id: P2, events: [opened(P2)] },
        { id: C, events: [opened(C), link(C, X, "part-of")] },
      ]),
    );
    const fs = issueKind.def.relate?.(log, { ...DEFAULT_ISSUE_OPTIONS, sources: new Map() }) ?? [];
    expect(fs.map((f) => [f.severity, f.rule, f.subject, f.message, f.related ?? null])).toEqual([
      ["error", "issue/reference-missing", X, `depends-on ${Y}, which is not in the log`, [Y]],
      ["error", "issue/reference-missing", X, `duplicate of ${M}, which is not in the log`, [M]],
      ["error", "issue/multiple-parents", X, `part of more than one issue: ${P1}, ${P2}`, [P1, P2]],
      [
        "warning",
        "issue/closed-with-open-children",
        X,
        `closed while its children ${C} are not closed`,
        [C],
      ],
    ]);
  });
});
