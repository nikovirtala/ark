import { MemoryTree, NO_NUMBERING } from "@nikovirtala/ledger";
import { TEST_HUMAN } from "@nikovirtala/ledger/testing";
import { describe, expect, it } from "vitest";
import { DEFAULT_ISSUES_CONFIG } from "../config.js";
import type { SourceLog } from "../kind.js";
import { type IssuesRead, readIssuesFrom } from "../log.js";
import { planLink } from "../plan.js";
import { decisionSources } from "../test-support/decisions.js";
import { IDS, issueEvent, issueFiles, LAYOUT, opened } from "../test-support/events.js";
import { MemoryLog } from "../test-support/plans.js";
import { listIssues, readyIssues, showIssue } from "../views.js";
import { relationBuilds } from "./relations.js";

const { A, B } = IDS;
const files = () =>
  issueFiles([
    {
      id: A,
      events: [
        opened(A),
        issueEvent(A, "linked", { data: { to: B, rel: "depends-on" } }),
        issueEvent(A, "linked", { data: { to: "adr:k3f9q8a1", rel: "implements" } }),
      ],
    },
    { id: B, events: [opened(B)] },
  ]);

async function read(sources: ReadonlyMap<string, SourceLog> | null): Promise<IssuesRead> {
  return readIssuesFrom(new MemoryTree(files()), {
    layout: LAYOUT,
    issues: DEFAULT_ISSUES_CONFIG,
    numbering: NO_NUMBERING,
    sources,
  });
}

// ark-package 1.5: following links is one pass of ledger's layer for each folded log. The checks
// (`relate`), the projection (derived fields), `show` and the link plans share it.
describe("the relation graph of a log", () => {
  it("is built once for a read, with the sources and without them", async () => {
    const decisions = await decisionSources({ k3f9q8a1: "accepted" });
    for (const sources of [new Map([["adr", decisions]]), new Map(), null]) {
      const before = relationBuilds();
      const r = await read(sources);
      expect(relationBuilds() - before).toBe(1);
      // What reads the log afterwards follows no link again.
      listIssues(r, { all: true });
      readyIssues(r);
      showIssue(r, A);
      expect(relationBuilds() - before).toBe(1);
    }
  });

  it("is built once more for the log a write would leave, and for no other", async () => {
    const log = new MemoryLog(files(), { numbering: NO_NUMBERING, sources: new Map() });
    const r = await log.read();
    const before = relationBuilds();
    const plan = await planLink(
      r,
      { id: A, to: B, rel: "relates-to", actor: TEST_HUMAN },
      log.context(r),
    );
    expect(plan.ok).toBe(true);
    expect(relationBuilds() - before).toBe(1);
  });
});
