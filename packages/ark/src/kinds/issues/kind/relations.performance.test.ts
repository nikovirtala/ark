import { resolveRelations } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { manyCopies, readOwnRelations, readRelations } from "../test-support/relations.js";

/** The fastest of `runs` runs of `f`, in milliseconds. */
function fastest(runs: number, f: () => void): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    f();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

describe("following every link of a log", () => {
  it("takes one pass: ten times the log takes about ten times as long", async () => {
    const own = await readOwnRelations();
    const big = await readRelations(manyCopies(10), { decisions: true });
    const links = (r: typeof own) =>
      [...r.issues.keys()].reduce((n, id) => n + r.graph.forward("issues", id).length, 0);
    expect(big.issues.size).toBe(10 * own.issues.size);
    expect(links(big)).toBe(10 * links(own));
    expect(big.graph.problems).toEqual([]);

    const one = fastest(5, () => resolveRelations({ logs: own.logs, sources: new Map() }));
    const ten = fastest(5, () => resolveRelations({ logs: big.logs, sources: new Map() }));
    console.info(
      `resolveRelations: ${own.issues.size} issues, ${own.decisions?.size} decisions, ${links(own)} links: ${one.toFixed(1)} ms; ten times as many: ${big.issues.size} issues, ${links(big)} links: ${ten.toFixed(1)} ms`,
    );
    expect(one).toBeLessThan(500);
    expect(ten).toBeLessThan(2000);
    expect(ten).toBeLessThan(Math.max(30 * one, 100));
  });
});
