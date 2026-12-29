import { describe, expect, it } from "vitest";
import type { AppliedEvent, EventDefs } from "../kind/types.js";
import { taskKind } from "../testing/relation-kinds.js";
import { currentLinks } from "./links.js";

const decl = taskKind.def.relations;
if (decl === undefined) throw new Error("tasks declare relations");

const applied = (type: string, data: Record<string, unknown>, id: string) =>
  ({
    event: { id, type, data },
    path: "",
    from: "open",
    to: "open",
  }) as unknown as AppliedEvent<string, EventDefs<string>>;

describe("currentLinks", () => {
  it("reads the events a declaration names, and no event whose type an object has", () => {
    const links = currentLinks("task", decl, [
      applied("constructor", { to: "x", rel: "depends-on" }, "E0"),
      applied("hasOwnProperty", { to: "x", rel: "depends-on" }, "E1"),
      applied("linked", { to: "t0000002", rel: "depends-on" }, "E2"),
    ]);
    expect(links).toEqual([{ rel: "depends-on", to: "t0000002", keeps: {}, event: "E2" }]);
  });

  it("keeps the first event and takes the later keeps", () => {
    const links = currentLinks("task", decl, [
      applied("linked", { to: "plan:t0000002", rel: "implements", phase: "1" }, "E1"),
      applied("linked", { to: "plan:t0000002", rel: "implements", phase: "2" }, "E2"),
    ]);
    expect(links).toEqual([
      { rel: "implements", to: "plan:t0000002", keeps: { phase: "2" }, event: "E1" },
    ]);
  });
});
