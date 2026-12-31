import { MemoryTree, NO_NUMBERING } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { DEFAULT_ISSUES_CONFIG } from "../config.js";
import { type IssueState, issueKind } from "../kind.js";
import { readIssuesFrom } from "../log.js";
import { foldFiles, IDS, issueFiles, LAYOUT } from "../test-support/events.js";
import {
  linked,
  OTHER_PHASE,
  openedInPlan,
  PHASE,
  PLAN,
  plain,
  planLinkFiles,
} from "../test-support/plan-links.js";
import { readyIssues, showIssue } from "../views.js";
import { relationsOf } from "./relations.js";

// ark-package/4.8: a link to a plan is read, with what it keeps, before anything writes one
// (ARK-52, ARK-53, ARK-57; ADR-0030).
const { A, B, C, D, E } = IDS;

const read = (files: Record<string, string>) =>
  readIssuesFrom(new MemoryTree(files), {
    layout: LAYOUT,
    issues: DEFAULT_ISSUES_CONFIG,
    numbering: NO_NUMBERING,
    sources: new Map(),
  });
const linksOf = (folded: Awaited<ReturnType<typeof foldFiles>>, id: string) =>
  (folded.subjects.get(id)?.state as IssueState | undefined)?.links ?? [];
const rules = (r: Awaited<ReturnType<typeof read>>) =>
  r.findings.map((f) => `${f.severity} ${f.rule}`);

describe("a log with the events of the plan kind's worked examples", async () => {
  const r = await read(planLinkFiles());
  const view = (id: string) => r.projection.views.get(id);

  it("has no finding, though no plan log exists to check the targets against", () => {
    expect(r.findings).toEqual([]);
    expect(r.projection.unfoldable).toEqual([]);
    expect(r.projection.unreadable).toEqual([]);
  });

  it("keeps the phase of `opened.parent` and of `linked`, in the state and the view", async () => {
    const folded = await foldFiles(planLinkFiles());
    const link = (id: string) => linksOf(folded, id);
    expect(link(A)).toEqual([
      { to: PLAN, rel: "part-of", event: expect.any(String), keeps: { phase: PHASE } },
    ]);
    expect(link(D)[0]?.keeps).toEqual({ phase: PHASE, milestone: "m1", weight: 3 });
    expect(link(C)[0]).not.toHaveProperty("keeps");
    expect(view(A)).toMatchObject({ parent: PLAN, parent_phase: PHASE });
    expect(view(D)).toMatchObject({ parent: PLAN, parent_phase: PHASE });
  });

  it("leaves parent_phase out of every issue whose parent keeps none", () => {
    expect(view(C)).not.toHaveProperty("parent_phase");
    expect(view(C)?.relates_to).toEqual([PLAN]);
  });

  it("reads what a version doesn't know as ignored, and never as an error", () => {
    const links = relationsOf(r.folded, { sources: new Map() }).forward("issues", D);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      keeps: { phase: PHASE },
      ignored: ["milestone", "weight"],
      target: { status: "not-here", kind: "plan" },
    });
  });

  it("shows the phase with the parent in `show`, in the document and in text", () => {
    expect(showIssue(r, A).references).toEqual([
      {
        rel: "parent",
        to: PLAN,
        display: PLAN,
        title: null,
        status: null,
        checked: false,
        phase: PHASE,
      },
    ]);
    const relates = showIssue(r, C).references;
    expect(relates).toEqual([
      { rel: "relates-to", to: PLAN, display: PLAN, title: null, status: null, checked: false },
    ]);
  });

  it("is ready when it would be ready without the plan", () => {
    const ready = readyIssues(r).issues.map((v) => v.id);
    expect(ready).toEqual([A, B, C, D]);
  });
});

describe("a later link to the same plan", async () => {
  const files = planLinkFiles();

  it("replaces the phase of the earlier one, in the state and the view (ARK-57)", async () => {
    const r = await read(files);
    const folded = await foldFiles(files);
    const links = linksOf(folded, B);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ to: PLAN, rel: "part-of", keeps: { phase: OTHER_PHASE } });
    expect(r.projection.views.get(B)?.parent_phase).toBe(OTHER_PHASE);
    expect(showIssue(r, B).references.map((x) => x.phase)).toEqual([OTHER_PHASE]);
    const forward = relationsOf(r.folded, { sources: new Map() }).forward("issues", B);
    expect(forward.map((l) => l.keeps)).toEqual([{ phase: OTHER_PHASE }]);
  });

  it("keeps the place and the first event of the link it replaces, as ledger does", async () => {
    const r = await read(files);
    const events = r.folded.subjects.get(B)?.applied.map((a) => a.event) ?? [];
    const first = events.find((e) => e.type === "linked")?.id;
    const link = linksOf(r.folded, B)[0];
    expect(link?.event).toBe(first);
    expect(relationsOf(r.folded, { sources: new Map() }).forward("issues", B)[0]?.event).toBe(
      first,
    );
  });

  it("takes nothing from the earlier link when the later one keeps none", async () => {
    const r = await read(
      issueFiles([
        {
          id: A,
          events: [
            plain(A, "Task"),
            linked(A, { to: PLAN, rel: "part-of", phase: PHASE }, 2),
            linked(A, { to: PLAN, rel: "part-of" }, 3),
          ],
        },
      ]),
    );
    expect(r.findings).toEqual([]);
    expect(r.projection.views.get(A)).not.toHaveProperty("parent_phase");
  });

  it("is replaced by a link of the same target too when the issue was opened in it", async () => {
    const r = await read(
      issueFiles([
        {
          id: A,
          events: [
            openedInPlan(A, "Task", PHASE),
            linked(A, { to: PLAN, rel: "part-of", phase: OTHER_PHASE }, 2),
          ],
        },
      ]),
    );
    expect(r.findings).toEqual([]);
    expect(r.projection.views.get(A)?.parent_phase).toBe(OTHER_PHASE);
  });

  it("is a second parent when it names another plan", async () => {
    const r = await read(
      issueFiles([
        {
          id: A,
          events: [
            openedInPlan(A, "Task", PHASE),
            linked(A, { to: "plan:9zzzzzzz", rel: "part-of", phase: PHASE }, 2),
          ],
        },
      ]),
    );
    expect(rules(r)).toEqual(["error issue/multiple-parents"]);
  });
});

describe("a link that only some relations may take", () => {
  it("reports depends-on and implements to a plan as a target of the wrong kind", async () => {
    const r = await read(
      issueFiles([
        {
          id: A,
          events: [
            plain(A, "One"),
            linked(A, { to: PLAN, rel: "depends-on" }, 2),
            linked(A, { to: PLAN, rel: "implements" }, 3),
          ],
        },
      ]),
    );
    expect(r.findings.map((f) => [f.severity, f.rule, f.message])).toEqual([
      [
        "error",
        "issue/target-kind",
        `depends-on ${PLAN}: depends-on needs an issue, and ${PLAN} is a plan`,
      ],
      [
        "error",
        "issue/target-kind",
        `implements ${PLAN}: implements needs a decision, and ${PLAN} is a plan`,
      ],
    ]);
  });

  it("says no decision log for a link to a decision that isn't here, as 0.12.0 did", async () => {
    const r = await read(
      issueFiles([
        {
          id: A,
          events: [
            plain(A, "One"),
            linked(A, { to: "adr:k3f9q8a1", rel: "implements" }, 2),
            linked(A, { to: "adr:k3f9q8a1", rel: "part-of" }, 3),
          ],
        },
      ]),
    );
    expect(r.findings.map((f) => [f.rule, f.message])).toEqual([
      [
        "issue/unknown-source",
        "implements adr:k3f9q8a1: no decision log in this repository (docs/adr)",
      ],
      [
        "issue/unknown-source",
        "part-of adr:k3f9q8a1: no decision log in this repository (docs/adr)",
      ],
    ]);
  });

  it("reports a plan link with a phase on a relation that keeps none without a finding", async () => {
    const r = await read(
      issueFiles([
        {
          id: A,
          events: [plain(A, "One"), linked(A, { to: PLAN, rel: "relates-to", phase: PHASE }, 2)],
        },
        {
          id: E,
          events: [plain(E, "Other"), linked(E, { to: A, rel: "part-of", phase: PHASE }, 2)],
        },
      ]),
    );
    expect(r.findings).toEqual([]);
    expect(r.projection.views.get(A)).not.toHaveProperty("parent_phase");
    // A phase on a link to an issue is read and ignored: only a plan's link keeps it.
    expect(r.projection.views.get(E)).not.toHaveProperty("parent_phase");
  });

  it("keeps a task in a plan ready beside an open child, as without the plan", async () => {
    const r = await read(
      issueFiles([
        { id: A, events: [openedInPlan(A, "Task", PHASE)] },
        { id: B, events: [plain(B, "Child"), linked(B, { to: A, rel: "part-of" }, 2)] },
      ]),
    );
    expect(readyIssues(r).issues.map((v) => v.id)).toEqual([B]);
    expect(issueKind.def.relations?.relations["part-of"]?.to).toEqual(["issues", "plan"]);
  });
});
