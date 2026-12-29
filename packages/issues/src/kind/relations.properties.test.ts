import { MemoryTree } from "@nikovirtala/ledger";
import fc from "fast-check";
import { expect, it } from "vitest";
import { arbIssueHistory } from "../test-support/history.js";
import { projectionDifferences, readRelations } from "../test-support/relations.js";

it("finds the links of generated issue logs that issues' own projection has", async () => {
  await fc.assert(
    fc.asyncProperty(
      arbIssueHistory({
        subjects: { min: 2, max: 8 },
        links: true,
        duplicates: true,
        decisions: ["adr:aaaaaaa1", "adr:aaaaaaa2"],
      }),
      async (h) => {
        const read = await readRelations(new MemoryTree(h.files), { decisions: false });
        expect(projectionDifferences(read)).toEqual([]);
        // The generated logs name decisions that no decision log holds: not here, not an error of
        // the log, and nothing else is wrong with a link.
        expect(read.graph.problems).toEqual([]);
      },
    ),
    { numRuns: 100, endOnFailure: true },
  );
});
