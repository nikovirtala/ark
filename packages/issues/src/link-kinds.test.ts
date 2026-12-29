import { expect, it } from "vitest";
import { DECISIONS } from "./link-kinds.js";

// What issues' library reads of adr's kind, as data that any kind has.
it("hands over the kind, its root, its config's name and how it reads a number", () => {
  expect(DECISIONS.name).toBe("adr");
  expect(DECISIONS.kind.sourceName).toBe("adr");
  expect(DECISIONS.defaultRoot).toBe("docs/adr");
  expect(DECISIONS.configName).toBe("adr");
  expect(["ADR-31", "adr31", "0031", "31", "?31", "x"].map(DECISIONS.parseNumber)).toEqual([
    31,
    31,
    31,
    31,
    null,
    null,
  ]);
});

it("keeps what a source or a link's end shows of a decision", () => {
  const view = {
    status: "superseded",
    display: "ADR-0031",
    title: "Use queues",
    effective: "m2x7p4d2",
  };
  expect(DECISIONS.foreign(view as never)).toEqual(view);
});
