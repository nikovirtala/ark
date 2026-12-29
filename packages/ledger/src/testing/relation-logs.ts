import { compileKind } from "../envelope/kind.js";
import type { EventEnvelope } from "../envelope/types.js";
import { foldLog } from "../fold/fold.js";
import { MemoryTree } from "../git/tree.js";
import { formatAt } from "../identity/time.js";
import { createUlidFactory } from "../identity/ulid.js";
import type { AnyKind, FoldedLogOf } from "../kind/types.js";
import { loadLog } from "../log/snapshot.js";
import { logFixtureFiles } from "./log-fixture.js";

/** One event of a subject, as a test writes it. */
export interface StepSpec {
  readonly type: string;
  readonly data?: Record<string, unknown>;
}

/** One subject of a log, as a test writes it: its events, oldest first. */
export interface SubjectSpec {
  readonly id: string;
  readonly steps: readonly StepSpec[];
}

const HUMAN = { kind: "human", name: "Test" } as const;
const BASE = Date.parse("2026-01-01T00:00:00Z");

/**
 * The events of `subjects` of `kind`: each step is one second after the previous step of the same
 * list position, and ids are increasing ULIDs, so the same specs always give the same events.
 */
export function specEvents(kind: AnyKind, subjects: readonly SubjectSpec[]): EventEnvelope[] {
  const id = createUlidFactory({ now: () => BASE, random: (b) => b.fill(0) });
  return subjects.flatMap((s, i) =>
    s.steps.map(
      (step, n): EventEnvelope => ({
        envelope: "ledger/v1",
        kind: kind.name,
        schema: kind.schema,
        id: id(),
        subject: s.id,
        type: step.type,
        at: formatAt(BASE + (i * 1000 + n + 1) * 1000),
        actor: HUMAN,
        data: step.data ?? {},
      }),
    ),
  );
}

/**
 * Folds `events` of `kind` as a log. `order` reorders the files the tree is built from, so a test
 * can show that the order of files doesn't matter.
 */
export async function foldEvents(
  kind: AnyKind,
  events: readonly EventEnvelope[],
  o: { readonly order?: (paths: string[]) => string[] } = {},
): Promise<FoldedLogOf<AnyKind>> {
  const layout = kind.layoutAt(kind.def.defaultRoot);
  const bySubject = new Map<string, EventEnvelope[]>();
  for (const e of events) bySubject.set(e.subject, [...(bySubject.get(e.subject) ?? []), e]);
  const files = logFixtureFiles({
    layout,
    subjects: [...bySubject].map(([id, es]) => ({ id, events: es })),
  });
  const paths = o.order === undefined ? Object.keys(files) : o.order(Object.keys(files));
  const tree = new MemoryTree(Object.fromEntries(paths.map((p) => [p, files[p] as string])));
  return foldLog(kind, await loadLog(tree, { kind: compileKind(kind), layout }));
}

/** `specEvents` then `foldEvents`. */
export const foldSpecs = (kind: AnyKind, subjects: readonly SubjectSpec[]) =>
  foldEvents(kind, specEvents(kind, subjects));
