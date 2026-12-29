import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = new URL("../", import.meta.url);
const NAMES = /\b(?:adr|issues?|decisions?)\b/i;

describe("the relations layer and the declaration", () => {
  it("name no kind that ledger doesn't define", () => {
    const files = [
      ...readdirSync(new URL("relations/", SRC)).map((f) => `relations/${f}`),
      "kind/relations.ts",
    ].filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    expect(files.length).toBeGreaterThan(2);
    for (const f of files) {
      const text = readFileSync(new URL(f, SRC), "utf8");
      expect(text.match(NAMES)?.[0], f).toBeUndefined();
    }
  });
});
