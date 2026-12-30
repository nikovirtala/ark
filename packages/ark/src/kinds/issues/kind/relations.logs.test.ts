import { MemoryTree, NO_NUMBERING } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { DEFAULT_ISSUES_CONFIG } from "../config.js";
import { DEFAULT_ISSUE_OPTIONS, issueKind, type SourceLog } from "../kind.js";
import { type IssuesRead, readIssuesFrom } from "../log.js";
import { decisionSource } from "../sources.js";
import { decisionLog } from "../test-support/decisions.js";
import {
  foldFiles,
  IDS,
  issueEvent,
  issueFiles,
  LAYOUT,
  numberingOf,
  opened,
} from "../test-support/events.js";
import { showIssue } from "../views.js";
import { relationBuilds } from "./relations.js";

// ark-package/1.5: the repository's decision log reaches `relate` as `IssueOptions.logs`, and a
// local source in `sources` is plain data, as in 0.12.0.
const { A } = IDS;
const [ACCEPTED, PROPOSED, MISSING] = ["k3f9q8a1", "m2x7p4d2", "r4tw9xd1"];
const implement = (to: string) =>
  issueEvent(A, "linked", { data: { to: `adr:${to}`, rel: "implements" } });
const files = () =>
  issueFiles([
    {
      id: A,
      events: [opened(A), implement(ACCEPTED), implement(PROPOSED), implement(MISSING)],
    },
  ]);

const messages = async (options: Parameters<NonNullable<typeof issueKind.def.relate>>[1]) =>
  (issueKind.def.relate?.(await foldFiles(files()), options) ?? []).map((f) => [
    f.severity,
    f.rule,
    f.message,
  ]);

const FINDINGS = [
  ["warning", "issue/implements-unaccepted", `implements adr:${PROPOSED}, which is proposed`],
  ["error", "issue/reference-missing", `implements adr:${MISSING}, which is not in source adr`],
];

describe("the decision log as data", async () => {
  const decisions = await decisionLog({ [ACCEPTED]: "accepted", [PROPOSED]: "proposed" });
  const local = decisionSource(decisions);
  const options = (adr: SourceLog | null, logs?: NonNullable<typeof decisions.log>[]) => ({
    ...DEFAULT_ISSUE_OPTIONS,
    sources: new Map(adr === null ? [] : [["adr", adr]]),
    ...(logs === undefined ? {} : { logs }),
  });

  it("is checked from a local source with no log, as in 0.12.0", async () => {
    expect(await messages(options(local))).toEqual(FINDINGS);
  });

  it("is checked from a copy of the source, and from one that went through structuredClone", async () => {
    expect(await messages(options({ ...local }))).toEqual(FINDINGS);
    expect(await messages(options(structuredClone(local)))).toEqual(FINDINGS);
  });

  it("follows the subjects of a source that was edited", async () => {
    const edited: SourceLog = {
      ...local,
      subjects: new Map(
        [...(local.subjects ?? [])].map(([id, s]) => [id, { ...s, status: "accepted" }]),
      ),
    };
    expect(await messages(options(edited))).toEqual([FINDINGS[1]]);
  });

  it("says no decision log when the source isn't there, and only then", async () => {
    expect((await messages(options(null))).map((m) => m[1])).toEqual([
      "issue/unknown-source",
      "issue/unknown-source",
      "issue/unknown-source",
    ]);
  });

  it("reads the log when one is given, and not the subjects of a source for the same kind", async () => {
    const edited: SourceLog = { ...local, subjects: new Map() };
    expect(await messages(options(edited, decisions.log ? [decisions.log] : []))).toEqual(FINDINGS);
    expect(await messages(options(null, decisions.log ? [decisions.log] : []))).toEqual(FINDINGS);
  });
});

describe("decisions without sources", async () => {
  const decisions = await decisionLog(
    { [ACCEPTED]: { status: "accepted", title: "Use queues" }, [PROPOSED]: "proposed" },
    numberingOf({ [ACCEPTED]: 1 }),
  );
  const read = (sources: IssuesRead["options"]["sources"]) =>
    readIssuesFrom(new MemoryTree(files()), {
      layout: LAYOUT,
      issues: DEFAULT_ISSUES_CONFIG,
      numbering: NO_NUMBERING,
      sources,
      decisions,
    });

  it("shows the titles, states and numbers of decisions, and checks no reference", async () => {
    const r = await read(null);
    expect(showIssue(r, A).references.slice(0, 2)).toEqual([
      {
        rel: "implements",
        to: `adr:${ACCEPTED}`,
        display: "ADR-0001",
        title: "Use queues",
        status: "accepted",
        checked: true,
      },
      {
        rel: "implements",
        to: `adr:${PROPOSED}`,
        display: PROPOSED,
        title: "A decision",
        status: "proposed",
        checked: true,
      },
    ]);
    expect(r.findings.filter((f) => f.rule.startsWith("issue/"))).toEqual([]);
  });

  it("builds the graph once, with the log, with and without sources", async () => {
    for (const sources of [null, new Map([["adr", decisionSource(decisions)]])]) {
      const before = relationBuilds();
      const r = await read(sources);
      showIssue(r, A);
      expect(relationBuilds() - before).toBe(1);
      expect(r.options.logs).toEqual([decisions.log]);
    }
  });
});
