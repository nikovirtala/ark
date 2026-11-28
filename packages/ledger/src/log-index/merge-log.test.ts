import { describe, expect, it } from "vitest";
import { MemoryTree } from "../git/tree.js";
import { normalizeLayout } from "../identity/layout.js";
import { mergeLog } from "./merge-log.js";

const layout = normalizeLayout({ root: "docs/log" });
const at = (files: Record<string, string>) => new MemoryTree(files);
const text = async (tree: { read(p: string): Promise<Uint8Array | null> }, path: string) => {
  const bytes = await tree.read(path);
  return bytes === null ? null : new TextDecoder().decode(bytes);
};
const paths = async (tree: { list(p: string): Promise<{ path: string }[]> }) =>
  (await tree.list("")).map((e) => e.path);

describe("mergeLog", () => {
  const base = { "docs/log/events/a": "a\n", "docs/log/items/x.md": "x\n" };

  it("takes a file the other side added, and keeps one ours added", async () => {
    const r = await mergeLog(
      {
        base: at(base),
        ours: at({ ...base, "docs/log/events/o": "o\n" }),
        theirs: at({ ...base, "docs/log/events/t": "t\n" }),
      },
      layout,
    );
    if (!r.merged) throw new Error(r.reason);
    expect(await paths(r.tree)).toEqual([
      "docs/log/events/a",
      "docs/log/events/o",
      "docs/log/events/t",
      "docs/log/items/x.md",
    ]);
    expect(await text(r.tree, "docs/log/events/t")).toBe("t\n");
  });

  it("takes an edit the other side made, and keeps ours", async () => {
    const r = await mergeLog(
      {
        base: at(base),
        ours: at({ ...base, "docs/log/events/a": "A\n" }),
        theirs: at({ ...base, "docs/log/items/x.md": "X\n" }),
      },
      layout,
    );
    if (!r.merged) throw new Error(r.reason);
    expect(await text(r.tree, "docs/log/events/a")).toBe("A\n");
    expect(await text(r.tree, "docs/log/items/x.md")).toBe("X\n");
  });

  it("takes a deletion the other side made, and keeps one of ours", async () => {
    const { "docs/log/items/x.md": _x, ...withoutX } = base;
    const { "docs/log/events/a": _a, ...withoutA } = base;
    const r = await mergeLog({ base: at(base), ours: at(withoutA), theirs: at(withoutX) }, layout);
    if (!r.merged) throw new Error(r.reason);
    expect(await paths(r.tree)).toEqual([]);
    expect(await r.tree.read("docs/log/items/x.md")).toBeNull();
  });

  it("accepts the same change on both sides", async () => {
    const same = { ...base, "docs/log/events/a": "A\n", "docs/log/events/n": "n\n" };
    const r = await mergeLog({ base: at(base), ours: at(same), theirs: at(same) }, layout);
    if (!r.merged) throw new Error(r.reason);
    expect(await text(r.tree, "docs/log/events/a")).toBe("A\n");
    expect(await text(r.tree, "docs/log/events/n")).toBe("n\n");
  });

  it("gives no merge when both sides changed a file differently", async () => {
    const r = await mergeLog(
      {
        base: at(base),
        ours: at({ ...base, "docs/log/items/x.md": "ours\n" }),
        theirs: at({ ...base, "docs/log/items/x.md": "theirs\n" }),
      },
      layout,
    );
    expect(r).toEqual({ merged: false, reason: "both sides changed docs/log/items/x.md" });
  });

  it("gives no merge when one side edited a file the other deleted", async () => {
    const { "docs/log/items/x.md": _x, ...withoutX } = base;
    const r = await mergeLog(
      {
        base: at(base),
        ours: at({ ...base, "docs/log/items/x.md": "ours\n" }),
        theirs: at(withoutX),
      },
      layout,
    );
    expect(r.merged).toBe(false);
  });

  it("gives no merge when both sides added the same path with different content", async () => {
    const r = await mergeLog(
      {
        base: at(base),
        ours: at({ ...base, "docs/log/events/n": "1\n" }),
        theirs: at({ ...base, "docs/log/events/n": "2\n" }),
      },
      layout,
    );
    expect(r).toEqual({ merged: false, reason: "both sides changed docs/log/events/n" });
  });

  it("ignores index.md and paths outside the log root", async () => {
    const r = await mergeLog(
      {
        base: at({ ...base, "docs/log/index.md": "b\n", "src/a.ts": "b\n" }),
        ours: at({ ...base, "docs/log/index.md": "o\n", "src/a.ts": "o\n" }),
        theirs: at({ ...base, "docs/log/index.md": "t\n", "src/a.ts": "t\n" }),
      },
      layout,
    );
    if (!r.merged) throw new Error(r.reason);
    expect(await text(r.tree, "docs/log/index.md")).toBe("o\n");
    expect(await text(r.tree, "src/a.ts")).toBe("o\n");
  });
});
