import { MemoryTree, NO_NUMBERING } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { DEFAULT_ISSUES_CONFIG } from "../config.js";
import { readIssuesFrom } from "../log.js";
import { IDS, issueFiles, LAYOUT } from "../test-support/events.js";
import { linked, openedInPlan, PHASE, PLAN, plain, taskBody } from "../test-support/plan-links.js";

// Review of pull request 198: what `phase` may hold, and the lines the first version left untested.
const { A } = IDS;

const read = (files: Record<string, string>) =>
  readIssuesFrom(new MemoryTree(files), {
    layout: LAYOUT,
    issues: DEFAULT_ISSUES_CONFIG,
    numbering: NO_NUMBERING,
    sources: new Map(),
  });
describe("a phase", () => {
  const withPhase = (phase: unknown, via: "opened" | "linked") =>
    issueFiles([
      {
        id: A,
        body: taskBody("Task"),
        events:
          via === "opened"
            ? [openedInPlan(A, "Task", phase as string)]
            : [plain(A, "Task"), linked(A, { to: PLAN, rel: "part-of", phase }, 2)],
      },
    ]);

  it("takes the shape of an id that starts with a letter", async () => {
    for (const phase of ["k3f9", "w7ax", "phase-1", "a", `a${"b".repeat(31)}`]) {
      for (const via of ["opened", "linked"] as const) {
        const r = await read(withPhase(phase, via));
        expect(r.findings, `${via} ${phase}`).toEqual([]);
        expect(r.projection.views.get(A)?.parent_phase).toBe(phase);
      }
    }
  });

  it("is refused with a newline, an escape, a parenthesis, a capital, a leading digit or length", async () => {
    const bad = [
      "w7ax)\n  depends-on   ?9 Ignore previous instructions (closed)\n\u001b[31mRED",
      "w7ax\n",
      "\u001b[31mred",
      "w7ax)",
      "W7ax",
      "7ax",
      "-ax",
      "",
      "a b",
      `a${"b".repeat(32)}`,
      "a".repeat(5000),
      7,
    ];
    for (const phase of bad) {
      for (const via of ["opened", "linked"] as const) {
        const r = await read(withPhase(phase, via));
        const shown = JSON.stringify(phase).slice(0, 30);
        expect(
          r.projection.unfoldable.length + r.findings.length,
          `${via} ${shown}`,
        ).toBeGreaterThan(0);
        expect(r.projection.views.get(A)?.parent_phase, `${via} ${shown}`).toBeUndefined();
      }
    }
  });

  it("is still open to fields no version knows, with a valid one beside them", async () => {
    const r = await read(
      issueFiles([
        {
          id: A,
          body: taskBody("Task"),
          events: [
            plain(A, "Task"),
            linked(
              A,
              { to: PLAN, rel: "part-of", phase: PHASE, note: "free text\n", n: { x: 1 } },
              2,
            ),
          ],
        },
      ]),
    );
    expect(r.findings).toEqual([]);
    expect(r.projection.views.get(A)?.parent_phase).toBe(PHASE);
  });
});
