import { MemoryTree } from "@nikovirtala/ledger";
import fc from "fast-check";
import { expect, it } from "vitest";
import { arbAdrHistory } from "../test-support/decision-arbs.js";
import { projectionDifferences, readRelations } from "../test-support/relations.js";

it("finds the links of generated decision logs that adr's own projection has", async () => {
  await fc.assert(
    fc.asyncProperty(arbAdrHistory({ subjects: { min: 2, max: 8 } }), async (h) => {
      const { views, graph } = await readRelations(new MemoryTree(h.files));
      expect(projectionDifferences(views, graph)).toEqual([]);
      expect(graph.problems).toEqual([]);
    }),
    { numRuns: 100, endOnFailure: true },
  );
});
