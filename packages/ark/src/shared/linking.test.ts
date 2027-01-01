import { describe, expect, it } from "vitest";
import type { KindEntry } from "../kinds.js";
import { type ResolvedRef, resolveRef } from "../refs.js";
import {
  ADR_12,
  adrOf12,
  ISSUE_12,
  issuesOf12,
  PLAN_ID,
  planOfViews,
  TASK_ISSUE,
} from "../test-support/ref-kinds.js";
import { checkLink } from "./linking.js";
import type { RecordSet } from "./record.js";

// The checks of `link` and `unlink` over kinds and logs made by hand: what only a later kind can
// show (a plan, a target that comes with a part) and what the repository tests can't reach. The
// ref forms are the real ones of adr and issues, and the example plan kind's (ARK-54, ARK-58).

const entry = (name: string) => ({ name }) as KindEntry;

/** A record set over adr, issues and the example plan kind, which resolves as `resolveRef` does. */
function setOf(o: { readonly plan: boolean; readonly parts?: Record<string, string> }): RecordSet {
  const refKinds = [adrOf12, issuesOf12, ...(o.plan ? [planOfViews] : [])];
  return {
    kinds: refKinds.map((k) => ({
      entry: entry(k.name),
      read: { log: { kind: k.kind }, sources: null, context: k.context },
    })),
    resolve: async (
      input: string,
      opts: { readonly narrow?: readonly string[]; readonly verb?: string } = {},
    ) => {
      const part = o.parts?.[input];
      if (part !== undefined) {
        return {
          id: ISSUE_12,
          display: "?12",
          number: 12,
          kind: "issues",
          part,
          form: "synthetic",
        } satisfies ResolvedRef;
      }
      return resolveRef(input, { kinds: refKinds, ...opts });
    },
    links: async () => [],
  } as unknown as RecordSet;
}

const check = (
  set: RecordSet,
  verb: "link" | "unlink",
  id: string,
  to: string,
  rel: string | null,
) => checkLink(set, verb, { id, to, rel });

describe("checkLink: link", () => {
  it("hands the writer an id of its own log bare, and another kind's as <kind>:<id>", async () => {
    const set = setOf({ plan: false });
    await expect(check(set, "link", "?4", "?12", "depends-on")).resolves.toMatchObject({
      id: TASK_ISSUE,
      to: ISSUE_12,
      rel: "depends-on",
    });
    await expect(check(set, "link", "?4", "12", "implements")).resolves.toMatchObject({
      to: `adr:${ADR_12}`,
      rel: "implements",
    });
  });

  it("reads a bare 12 by the relation: the decision under implements, the issue under depends-on", async () => {
    const set = setOf({ plan: false });
    expect((await check(set, "link", "?4", "12", "implements")).to).toBe(`adr:${ADR_12}`);
    expect((await check(set, "link", "?4", "12", "depends-on")).to).toBe(ISSUE_12);
    expect((await check(set, "link", "?4", "12", null)).to).toBe(ISSUE_12);
  });

  it("refuses a target the resolver gives with a part, under every relation", async () => {
    const set = setOf({ plan: false, parts: { "x/2": "2" } });
    for (const rel of ["part-of", "relates-to", "depends-on"]) {
      await expect(check(set, "link", "?4", "x/2", rel)).rejects.toThrow(
        /names a part of a record; no relation keeps a part yet, so link takes the record alone/,
      );
    }
  });

  it.each(["session-views", "session-views/2", "plan:session-views", "plan:p4n8b2tz/2"])(
    "refuses the plan %s under part-of and relates-to, as a present plan kind has it",
    async (to) => {
      const set = setOf({ plan: true });
      for (const rel of ["part-of", "relates-to"]) {
        await expect(check(set, "link", "?4", to, rel)).rejects.toThrow(
          /is a plan; this version reads links to plans but does not write them yet/,
        );
      }
    },
  );

  it("refuses a plan under a relation that doesn't point at plans, naming the relations toward it", async () => {
    const set = setOf({ plan: true });
    await expect(check(set, "link", "?4", "session-views", "depends-on")).rejects.toThrow(
      "depends-on from issues points at issues, and p4n8b2tz is in plan; from issues to plan you can write part-of and relates-to",
    );
    // The task of a plan is an issue: it links as one.
    await expect(check(set, "link", "?4", "session-views/2.4", "part-of")).resolves.toMatchObject({
      to: TASK_ISSUE,
    });
  });

  it("refuses a relation the starting kind doesn't write, for a kind with none", async () => {
    const set = setOf({ plan: true });
    // The example plan kind declares no relations.
    await expect(check(set, "link", "session-views", "?12", "relates-to")).rejects.toThrow(
      "plan declares no relation that a link can write",
    );
  });

  it("refuses a starting ref that names a part", async () => {
    const set = setOf({ plan: false, parts: { "x/2": "2" } });
    await expect(check(set, "link", "x/2", "?12", "relates-to")).rejects.toThrow(
      "a link starts at a record, not at a part of one",
    );
  });
});

describe("checkLink: unlink", () => {
  it("refuses a decision with the reason, and a plan's event that doesn't exist", async () => {
    const set = setOf({ plan: true });
    await expect(check(set, "unlink", "ADR-12", "ADR-12", null)).rejects.toThrow(
      "adr has no event that removes a link, so ADR-0012 can't be unlinked",
    );
  });

  it("hands a target with a colon to the writer as it is, a plan's among them", async () => {
    const set = setOf({ plan: false });
    for (const to of [
      "plan:p4n8b2tz",
      "plan:p4n8b2tz/w7ax",
      `adr:${ADR_12}`,
      "platform:k3f9q8a1",
    ]) {
      await expect(check(set, "unlink", "?4", to, null)).resolves.toMatchObject({ to, rel: null });
    }
  });

  it("reads a bare target by the relations of the unlinking event", async () => {
    const set = setOf({ plan: false });
    await expect(check(set, "unlink", "?4", "12", "implements")).resolves.toMatchObject({
      to: `adr:${ADR_12}`,
    });
    await expect(check(set, "unlink", "?4", "12", "depends-on")).resolves.toMatchObject({
      to: ISSUE_12,
    });
    await expect(check(set, "unlink", "?4", "12", null)).rejects.toThrow(
      /^12 matches ADR-0012 and \?12;/,
    );
  });

  it("refuses a relation the event doesn't carry", async () => {
    const set = setOf({ plan: false });
    await expect(check(set, "unlink", "?4", "?12", "supersedes")).rejects.toThrow(
      "unknown relation supersedes; issues can remove depends-on, part-of, relates-to and implements",
    );
  });
});

describe("the tools' availability", () => {
  it("says ark_unlink is available when a kind has an event that removes a link", async () => {
    const { SHARED_VERBS } = await import("./index.js");
    const unlink = SHARED_VERBS.find((v) => v.name === "unlink");
    const link = SHARED_VERBS.find((v) => v.name === "link");
    const { adrKind } = await import("../kinds/adr/kind.js");
    const { issueKind } = await import("../kinds/issues/kind.js");
    expect(unlink?.mcp.available?.([adrKind])).toBe(false);
    expect(unlink?.mcp.available?.([])).toBe(false);
    expect(unlink?.mcp.available?.([issueKind])).toBe(true);
    expect(unlink?.mcp.available?.([adrKind, issueKind])).toBe(true);
    expect(link?.mcp.available).toBeUndefined();
    expect(PLAN_ID).toBe("p4n8b2tz");
  });
});
