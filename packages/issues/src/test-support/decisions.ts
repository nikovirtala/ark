import { adrKind } from "@nikovirtala/adr/kind";
import {
  compileKind,
  type EventEnvelope,
  formatAt,
  loadLog,
  MemoryTree,
  NO_NUMBERING,
  type Numbering,
  ulid,
} from "@nikovirtala/ledger";
import { logFixtureFiles, TEST_HUMAN } from "@nikovirtala/ledger/testing";
import type { SourceLog } from "../kind.js";
import { type DecisionLogRead, decisionLogOf, decisionSource } from "../sources.js";

/** One decision of a hand-made decision log: where its events lead, and what supersedes it. */
export interface DecisionSpec {
  readonly status: "proposed" | "accepted" | "rejected" | "withdrawn" | "deprecated" | "superseded";
  /** The decision that supersedes it, for `superseded`. */
  readonly by?: string;
  readonly title?: string;
}

const EVIDENCE = { body_sha256: "a".repeat(64) };

/** The events that leave `id` in `spec.status`. */
function eventsOf(id: string, spec: DecisionSpec): EventEnvelope[] {
  const n = 0;
  const event = (type: string, data: Record<string, unknown>, reason?: string): EventEnvelope => ({
    envelope: "ledger/v1",
    kind: adrKind.name,
    schema: adrKind.schema,
    id: ulid(),
    subject: id,
    type,
    at: formatAt(Date.parse("2026-02-01T00:00:00Z") + n * 60_000),
    actor: TEST_HUMAN,
    data,
    ...(reason === undefined ? {} : { reason }),
  });
  const out = [
    event("proposed", {
      title: spec.title ?? "A decision",
      template: "nygard",
      template_version: 1,
    }),
  ];
  switch (spec.status) {
    case "proposed":
      break;
    case "withdrawn":
      out.push(event("withdrawn", {}));
      break;
    case "rejected":
      out.push(event("rejected", {}, "no"));
      break;
    case "accepted":
    case "deprecated":
    case "superseded":
      out.push(event("accepted", EVIDENCE));
      if (spec.status === "deprecated") out.push(event("deprecated", {}, "old"));
      if (spec.status === "superseded") out.push(event("superseded", { by: spec.by ?? "" }));
  }
  return out;
}

/**
 * A decision log of the given decisions, read as `readDecisionLog` reads one, from a MemoryTree:
 * what a repository with a `docs/adr` has, for tests that need `adr:<id>` links to resolve.
 */
export async function decisionLog(
  decisions: Readonly<Record<string, DecisionSpec | DecisionSpec["status"]>>,
  numbering: Numbering = NO_NUMBERING,
): Promise<DecisionLogRead> {
  const layout = adrKind.layoutAt("docs/adr");
  const files = logFixtureFiles({
    layout,
    subjects: Object.entries(decisions).map(([id, spec]) => ({
      id,
      events: eventsOf(id, typeof spec === "string" ? { status: spec } : spec),
    })),
  });
  const snapshot = await loadLog(new MemoryTree(files), { kind: compileKind(adrKind), layout });
  return decisionLogOf(snapshot, null, numbering);
}

/** The `adr` source of `IssueOptions.sources` for `decisionLog(decisions)`. */
export async function decisionSources(
  decisions: Readonly<Record<string, DecisionSpec | DecisionSpec["status"]>>,
  numbering: Numbering = NO_NUMBERING,
): Promise<SourceLog> {
  return decisionSource(await decisionLog(decisions, numbering));
}
