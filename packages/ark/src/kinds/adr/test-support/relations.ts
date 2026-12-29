import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compileKind,
  foldLog,
  loadLog,
  NO_NUMBERING,
  projectLog,
  type RelationGraph,
  resolveRelations,
} from "@nikovirtala/ledger";
import { treeFromDisk } from "@nikovirtala/ledger/testing";
import { adrKind, type DecisionView } from "../kind.js";

/** The relations of a decision's `linked` events. */
export const LINK_RELS = ["relates-to", "refines", "depends-on"];

/** ark's own repository: where its decision log is read from. */
export const REPO_ROOT = resolve(
  fileURLToPath(new URL("../../../../../../docs/adr/", import.meta.url)),
  "../..",
);

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const tuples = (xs: readonly (readonly string[])[]) => xs.map((x) => x.join(" ")).sort(cmp);

/** The fold of a decision log in `tree`, its projection and the links ledger finds. */
export async function readRelations(tree: Parameters<typeof loadLog>[0], root = "docs/adr") {
  const layout = adrKind.layoutAt(root);
  const log = foldLog(adrKind, await loadLog(tree, { kind: compileKind(adrKind), layout }));
  const views = projectLog(adrKind, log, { numbering: NO_NUMBERING }).views;
  const graph = resolveRelations({
    logs: [{ kind: adrKind, log }],
    sources: new Map(),
  });
  return { log, views, graph };
}

/** ark's own decision log, read from the work tree. */
export const readOwnRelations = () =>
  readRelations(treeFromDisk(REPO_ROOT, ["docs/adr/events", "docs/adr/decisions"]));

/**
 * Where what ledger finds from the declaration differs from what adr's own projection holds, forwards
 * and backwards: the links of `linked`, the decisions a proposal declares it supersedes, the
 * decision that replaced one, the decisions a decision replaced (backwards), and the chain to the
 * decision in force. `[]` when they are the same.
 */
export function projectionDifferences(
  views: ReadonlyMap<string, DecisionView>,
  graph: RelationGraph,
): string[] {
  const out: string[] = [];
  const differ = (where: string, ledger: readonly string[], tool: readonly string[]) => {
    if (JSON.stringify(ledger) !== JSON.stringify(tool)) {
      out.push(`${where}: ledger ${JSON.stringify(ledger)}, adr ${JSON.stringify(tool)}`);
    }
  };
  for (const [id, v] of views) {
    const fwd = graph.forward("adr", id);
    differ(
      `${id} links`,
      fwd.filter((l) => LINK_RELS.includes(l.rel)).map((l) => `${l.rel} ${l.to}`),
      v.links.map((l) => `${l.rel} ${l.to}`),
    );
    differ(
      `${id} supersedes (declared)`,
      fwd.filter((l) => l.rel === "supersedes").map((l) => l.to),
      v.declared_supersedes,
    );
    differ(
      `${id} superseded by`,
      fwd.filter((l) => l.rel === "superseded-by").map((l) => l.to),
      v.superseded_by === null ? [] : [v.superseded_by],
    );

    const back = graph.backward("adr", id);
    differ(
      `${id} supersedes (derived)`,
      back
        .filter((l) => l.rel === "superseded-by")
        .map((l) => l.from.id)
        .sort(cmp),
      v.supersedes,
    );
    const inverse = (rels: readonly string[]) =>
      tuples(
        [...views.values()].flatMap((w) =>
          w.links.filter((l) => l.to === id && rels.includes(l.rel)).map((l) => [w.id, l.rel]),
        ),
      );
    differ(
      `${id} linked from`,
      tuples(back.filter((l) => LINK_RELS.includes(l.rel)).map((l) => [l.from.id, l.rel])),
      inverse(LINK_RELS),
    );
    differ(
      `${id} declared as superseded by`,
      tuples(back.filter((l) => l.rel === "supersedes").map((l) => [l.from.id])),
      tuples(
        [...views.values()].filter((w) => w.declared_supersedes.includes(id)).map((w) => [w.id]),
      ),
    );

    const end = graph.end("adr", id);
    const chain = v.chain.slice(1);
    if (end === null) {
      out.push(`${id}: ledger has no record`);
      continue;
    }
    differ(`${id} stand-in`, end.standIn?.chain ?? [], chain);
    const ended = end.standIn?.ended ?? "record";
    if (v.effective === null) {
      if (ended !== "cycle") out.push(`${id}: adr has a cycle, ledger ends ${ended}`);
    } else if (ended === "cycle") {
      out.push(`${id}: ledger has a cycle, adr's decision in force is ${v.effective}`);
    } else {
      differ(`${id} in force`, [end.standIn?.chain.at(-1) ?? id], [v.effective]);
    }
    if (end.state !== v.status || end.display !== v.display || end.title !== v.title) {
      out.push(`${id}: the end says ${end.state} ${end.display} ${end.title}`);
    }
    for (const l of fwd) {
      const t = l.target;
      const there = t.status === "found" ? views.get(t.end.id) : undefined;
      if (t.status === "found" && there === undefined) out.push(`${id}: ${l.to} found, not viewed`);
      if (t.status !== "found" && views.has(l.to))
        out.push(`${id}: ${l.to} is viewed, ${t.status}`);
      if (there !== undefined && t.status === "found" && t.end.state !== there.status) {
        out.push(`${id}: ${l.to} is ${there.status}, the link end says ${t.end.state}`);
      }
    }
  }
  return out;
}
