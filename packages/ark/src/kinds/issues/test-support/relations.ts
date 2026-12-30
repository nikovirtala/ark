import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compileKind,
  type EventEnvelope,
  foldLog,
  type KindLog,
  loadLog,
  MemoryTree,
  NO_NUMBERING,
  projectLog,
  type RelationGraph,
  type RelationSource,
  resolveRelations,
} from "@nikovirtala/ledger";
import { filesFromDisk, treeFromDisk } from "@nikovirtala/ledger/testing";
import { adrKind, type DecisionView } from "../../adr/kind.js";
import { type IssueView, issueKind } from "../kind.js";
import { referenceModel } from "./oracle.js";

/** ark's own repository: where its logs are read from. */
const ISSUES_DIR = fileURLToPath(new URL("../../../../../../docs/issues/", import.meta.url));
const ADR_DIR = fileURLToPath(new URL("../../../../../../docs/adr/", import.meta.url));
export const REPO_ROOT = resolve(ISSUES_DIR, "../..");
if (resolve(ADR_DIR, "../..") !== REPO_ROOT) throw new Error("docs/adr and docs/issues differ");

type Tree = Parameters<typeof loadLog>[0];

/** What `readRelations` read: both logs, their projections and the links ledger finds. */
export interface Read {
  /** The events of the issue log, as the oracle replays them. */
  readonly steps: readonly { subject: string; path: string; event: EventEnvelope }[];
  readonly issues: ReturnType<typeof projectLog<typeof issueKind>>["views"];
  readonly decisions: ReadonlyMap<string, DecisionView> | null;
  readonly graph: RelationGraph;
  readonly logs: readonly KindLog[];
}

/**
 * The issue log in `tree` and, when `decisions` is set, the decision log, folded and projected,
 * with the links ledger finds between them and into `sources`.
 */
export async function readRelations(
  tree: Tree,
  o: {
    readonly decisions: boolean;
    readonly sources?: ReadonlyMap<string, RelationSource> | null;
  },
): Promise<Read> {
  const issueLog = foldLog(
    issueKind,
    await loadLog(tree, {
      kind: compileKind(issueKind),
      layout: issueKind.layoutAt("docs/issues"),
    }),
  );
  const logs: KindLog[] = [{ kind: issueKind, log: issueLog }];
  let decisions: ReadonlyMap<string, DecisionView> | null = null;
  if (o.decisions) {
    const adrLog = foldLog(
      adrKind,
      await loadLog(tree, { kind: compileKind(adrKind), layout: adrKind.layoutAt("docs/adr") }),
    );
    logs.push({ kind: adrKind, log: adrLog });
    decisions = projectLog(adrKind, adrLog, { numbering: NO_NUMBERING }).views;
  }
  const steps = [...issueLog.subjects.values()].flatMap((s) =>
    s.loaded.events.flatMap((e) =>
      e.event === null ? [] : [{ subject: s.id, path: e.path, event: e.event }],
    ),
  );
  return {
    steps,
    issues: projectLog(issueKind, issueLog, { numbering: NO_NUMBERING }).views,
    decisions,
    logs,
    graph: resolveRelations({ logs, sources: o.sources === undefined ? new Map() : o.sources }),
  };
}

/** ark's own two logs, read from the work tree. */
export const readOwnRelations = () =>
  readRelations(
    treeFromDisk(REPO_ROOT, [
      "docs/issues/events",
      "docs/issues/items",
      "docs/adr/events",
      "docs/adr/decisions",
    ]),
    { decisions: true },
  );

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sortedUnique = (xs: Iterable<string>) => [...new Set(xs)].sort(cmp);

/**
 * Where what ledger finds from the declaration differs from an independent replay of the same
 * events (the oracle, which shares no code with issues' kind) and from the projections of both
 * kinds, forwards and backwards: parent, children, dependencies, what they block, relations,
 * decisions an issue implements, what it duplicates, the canonical issue, and what ledger says
 * about each record (its state, its display and title) and each decision (its status, its display
 * and the decision in force) against the kind's own projection. `[]` when they are the same.
 */
export function projectionDifferences(read: Read): string[] {
  const { issues, decisions, graph } = read;
  const { models } = referenceModel(read.steps);
  const out: string[] = [];
  const differ = (where: string, ledger: readonly string[], tool: readonly string[]) => {
    if (JSON.stringify(ledger) !== JSON.stringify(tool)) {
      out.push(`${where}: ledger ${JSON.stringify(ledger)}, replay ${JSON.stringify(tool)}`);
    }
  };
  const targets = (id: string, rel: string) =>
    sortedUnique(
      graph
        .forward("issues", id)
        .filter((l) => l.rel === rel)
        .map((l) => l.to),
    );
  const sources = (id: string, rel: string) =>
    sortedUnique(
      graph
        .backward("issues", id)
        .filter((l) => l.rel === rel && l.from.id !== id)
        .map((l) => l.from.id),
    );
  // The replay's own: what an issue links to, what it is a duplicate of, and its canonical issue.
  const linksOf = (id: string, rel: string) =>
    (models.get(id)?.links ?? []).filter((l) => l.rel === rel).map((l) => l.to);
  const dupOf = (id: string) => {
    const m = models.get(id);
    return m?.state === "closed" && m.duplicateOf !== null ? m.duplicateOf : null;
  };
  const canonical = (id: string): string | null => {
    const seen = [id];
    let cur = id;
    for (;;) {
      const next = dupOf(cur);
      if (next === null || !models.has(next)) return cur;
      if (seen.includes(next)) return null;
      seen.push(next);
      cur = next;
    }
  };
  const holding = (id: string, test: (other: string) => boolean) =>
    [...models.keys()].filter((o) => o !== id && test(o)).sort();

  for (const [id, v] of issues as ReadonlyMap<string, IssueView>) {
    const fwd = graph.forward("issues", id);
    differ(
      `${id} parent`,
      [fwd.find((l) => l.rel === "part-of")?.to ?? ""],
      [linksOf(id, "part-of")[0] ?? ""],
    );
    differ(`${id} depends on`, targets(id, "depends-on"), sortedUnique(linksOf(id, "depends-on")));
    differ(`${id} relates to`, targets(id, "relates-to"), sortedUnique(linksOf(id, "relates-to")));
    differ(`${id} implements`, targets(id, "implements"), sortedUnique(linksOf(id, "implements")));
    differ(
      `${id} duplicate of`,
      fwd.filter((l) => l.rel === "duplicate-of").map((l) => l.to),
      dupOf(id) === null ? [] : [dupOf(id) as string],
    );
    differ(
      `${id} children`,
      sources(id, "part-of"),
      holding(id, (o) => linksOf(o, "part-of").includes(id)),
    );
    differ(
      `${id} blocks`,
      sources(id, "depends-on"),
      holding(id, (o) => linksOf(o, "depends-on").includes(id)),
    );
    differ(
      `${id} duplicates`,
      sources(id, "duplicate-of"),
      holding(id, (o) => dupOf(o) === id),
    );

    // The canonical issue is the last folded issue on the chain of duplicates; null on a cycle.
    const end = graph.end("issues", id);
    if (end === null) {
      out.push(`${id}: ledger has no record`);
      continue;
    }
    const s = end.standIn;
    const standing =
      s === null
        ? id
        : s.ended === "cycle"
          ? null
          : s.ended === "missing"
            ? (s.chain.at(-2) ?? id)
            : (s.chain.at(-1) ?? id);
    differ(`${id} canonical`, [standing ?? ""], [canonical(id) ?? ""]);
    if (end.state !== v.state || end.display !== v.display || end.resolution !== v.resolution) {
      out.push(`${id}: the end says ${end.state} ${end.display} ${end.resolution}`);
    }
    if (end.state !== models.get(id)?.state || end.resolution !== models.get(id)?.resolution) {
      out.push(`${id}: the replay says ${models.get(id)?.state} ${models.get(id)?.resolution}`);
    }
    if (end.title !== v.title) out.push(`${id}: the end's title is ${end.title}, not ${v.title}`);

    // Each decision an issue implements, as ledger describes it against adr's own projection.
    for (const l of fwd.filter((x) => x.rel === "implements")) {
      const t = l.target;
      const adrId = l.to.startsWith("adr:") ? l.to.slice(4) : null;
      const d = adrId === null ? undefined : decisions?.get(adrId);
      if (d === undefined) {
        if (t.status === "found") out.push(`${id}: ${l.to} found, but adr doesn't have it`);
        continue;
      }
      if (t.status !== "found") {
        out.push(`${id}: ${l.to} is ${d.status} in adr, ledger says ${t.status}`);
        continue;
      }
      const e = t.end;
      const inForce =
        e.standIn === null ? e.id : e.standIn.ended === "cycle" ? null : e.standIn.chain.at(-1);
      if (e.state !== d.status || e.display !== d.display || e.title !== d.title) {
        out.push(
          `${id}: ${l.to} is ${d.status} ${d.display}, the end says ${e.state} ${e.display}`,
        );
      }
      differ(`${id} ${l.to} in force`, [inForce ?? ""], [d.effective ?? ""]);
    }
  }
  return out;
}

/**
 * `copies` copies of the files of ark's own two logs, as one repository: copy 0 is the original, and
 * each other copy has its own ids (the first character changed everywhere an id is written), so
 * links stay inside a copy. For measuring a log many times the size of ark's.
 */
export function manyCopies(copies: number): MemoryTree {
  const prefixes = [
    "docs/issues/events",
    "docs/issues/items",
    "docs/adr/events",
    "docs/adr/decisions",
  ];
  const files = filesFromDisk(REPO_ROOT, prefixes);
  const ids = new Set<string>();
  for (const path of files.keys()) {
    const m = /\/(?:events|items|decisions)\/([0-9a-hjkmnp-tv-z]{8})[/-]/.exec(path);
    if (m?.[1] !== undefined) ids.add(m[1]);
  }
  const FIRST = "0123456789abcdefghjkmnpqrstvwxyz";
  const mapped = (copy: number) => (id: string) =>
    `${FIRST[(FIRST.indexOf(id[0] ?? "0") + copy) % 32]}${id.slice(1)}`;
  const out: Record<string, string> = {};
  const decoder = new TextDecoder();
  const TOKEN = /(?<![0-9a-z])[0-9a-hjkmnp-tv-z]{8}(?![0-9a-z])/g;
  for (let copy = 0; copy < copies; copy++) {
    const of = mapped(copy);
    const rewrite = (s: string) => s.replace(TOKEN, (t) => (ids.has(t) ? of(t) : t));
    for (const [path, bytes] of files) {
      const text = decoder.decode(bytes);
      out[rewrite(path)] = path.endsWith(".yaml") || path.endsWith(".md") ? rewrite(text) : text;
    }
  }
  const copiedIds = new Set<string>();
  for (let copy = 0; copy < copies; copy++) for (const id of ids) copiedIds.add(mapped(copy)(id));
  if (copiedIds.size !== ids.size * copies) throw new Error("the copies' ids collide");
  return new MemoryTree(out);
}
