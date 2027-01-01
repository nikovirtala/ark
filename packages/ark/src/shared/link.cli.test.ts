import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eventsOf, inCopy, porcelain } from "../test-support/link-fixture.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark link` as a person runs it: the relation narrows the target, and what is written is the
// starting kind's own event and document (ARK-7). The built `ark` runs, as the other CLI tests of
// this package do (`pnpm build` comes first).

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

describe("ark link: the second worked example", { timeout: 60_000 }, () => {
  it("writes one linked event under the issue, and the decision lists it derived", async () => {
    await inCopy(f.repo, async (ark, repo) => {
      const before = porcelain(repo);
      const r = ark("link", "?3", "ADR-1", "--rel", "implements", "--json");
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      const doc = JSON.parse(r.stdout);
      expect(doc).toMatchObject({ format: "issues-write/v1", command: "link", ok: true });
      expect(doc.issue.id).toBe(f.issue.blocker);
      // One event, under the issue, and nothing in the decision's log.
      const events = eventsOf(repo, "docs/issues/events", "linked");
      const mine = events.filter((e) => e.subject === f.issue.blocker);
      expect(mine).toHaveLength(1);
      expect(mine[0]?.data).toMatchObject({ rel: "implements", to: `adr:${f.decision.base}` });
      const added = porcelain(repo).filter((l) => !before.includes(l));
      expect(added).toHaveLength(1);
      expect(added[0]).toMatch(/^A {2}docs\/issues\/events\/.+-linked\.yaml$/);
      expect(added.some((l) => l.includes("docs/adr"))).toBe(false);

      const shown = ark("show", "ADR-1");
      expect(shown.status).toBe(0);
      expect(shown.stdout).toMatch(/implemented by +\?3 Provision the host/);
    });
  });

  it("prints the write text of the issue's own command", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "?3", "ADR-1", "--rel", "implements");
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/^linked \?3: Provision the host\n/);
    });
  });

  it("prints the write text of the decision's own command for a decision", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "ADR-1", "ADR-4", "--rel", "depends-on");
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("ADR-0001");
      const again = ark("link", "ADR-1", "ADR-4", "--rel", "depends-on", "--json");
      expect(JSON.parse(again.stdout)).toMatchObject({ format: "adr-write/v1", ok: true });
      expect(JSON.parse(again.stdout).written).toEqual([]);
    });
  });
});

describe("ark link: the relation narrows the target", { timeout: 60_000 }, () => {
  it("reads a bare 1 as ADR-0001 with implements", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const r = ark("link", "?3", "1", "--rel", "implements");
      expect(r.status, r.stderr).toBe(0);
      const e = eventsOf(repo, "docs/issues/events", "linked").find(
        (x) => x.subject === f.issue.blocker,
      );
      expect(e?.data).toMatchObject({ rel: "implements", to: `adr:${f.decision.base}` });
    });
  });

  it("reads a bare 1 as ?1 with depends-on", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const r = ark("link", "?3", "1", "--rel", "depends-on");
      expect(r.status, r.stderr).toBe(0);
      const e = eventsOf(repo, "docs/issues/events", "linked").find(
        (x) => x.subject === f.issue.blocker,
      );
      expect(e?.data).toMatchObject({ rel: "depends-on", to: f.issue.impl });
    });
  });

  it("links with relates-to by default, and a bare number is the issue's", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const r = ark("link", "?3", "5");
      expect(r.status, r.stderr).toBe(0);
      const e = eventsOf(repo, "docs/issues/events", "linked").find(
        (x) => x.subject === f.issue.blocker,
      );
      expect(e?.data).toMatchObject({ rel: "relates-to", to: f.issue.canonical });
    });
  });

  it("refuses a starting ref that two kinds have, and lists both with '?1' quoted", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const before = porcelain(repo);
      const r = ark("link", "1", "?2");
      expect(r).toEqual({
        status: 2,
        stdout: "",
        stderr:
          "ark: error: 1 matches ADR-0001 and ?1; run ark adr link 1 or ark issues link 1, or write ADR-1 or '?1'\n",
      });
      expect(porcelain(repo)).toEqual(before);
    });
  });
});
