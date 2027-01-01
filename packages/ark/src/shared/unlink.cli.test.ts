import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Repo, runArkCli } from "../test-support/ark-mcp.js";
import { eventsOf, inCopy, porcelain } from "../test-support/link-fixture.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark unlink` as a person runs it: the relation narrows the target as `link` does, a stored
// target always works, and a decision can't be unlinked because adr has no event that removes a
// link (ARK-33). The built `ark` runs (`pnpm build` comes first).

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

const unlinked = (repo: Repo, subject: string) =>
  eventsOf(repo, "docs/issues/events", "unlinked").filter((e) => e.subject === subject);

describe("ark unlink", { timeout: 60_000 }, () => {
  it("removes a link through the issue, with its own write document", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const r = ark("unlink", "?1", "ADR-1", "--rel", "implements", "--json");
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({
        format: "issues-write/v1",
        command: "unlink",
        ok: true,
      });
      const e = unlinked(repo, f.issue.impl);
      expect(e).toHaveLength(1);
      expect(e[0]?.data).toMatchObject({ rel: "implements", to: `adr:${f.decision.base}` });
      // The decision's log holds nothing of it, and it no longer lists the issue.
      expect(eventsOf(repo, "docs/adr", "unlinked")).toEqual([]);
      expect(ark("show", "ADR-1").stdout).not.toMatch(/implemented by +\?1 /);
    });
  });

  it("removes the only link without --rel", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const r = ark("unlink", "?1", "ADR-1");
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toMatch(/^unlinked \?1: Install Postgres\n/);
      expect(unlinked(repo, f.issue.impl)).toHaveLength(1);
    });
  });

  it("reads a bare number by the relation: --rel depends-on makes 3 the issue", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const r = ark("unlink", "?4", "3", "--rel", "depends-on");
      expect(r.status, r.stderr).toBe(0);
      expect(unlinked(repo, f.issue.blocked)[0]?.data).toMatchObject({
        rel: "depends-on",
        to: f.issue.blocker,
      });
    });
  });

  it("refuses a bare number that more than one kind could be, when no relation narrows it", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const before = porcelain(repo);
      const r = ark("unlink", "?4", "3");
      expect(r).toEqual({
        status: 2,
        stdout: "",
        stderr:
          "ark: error: 3 matches ADR-0003 and ?3; run ark adr unlink 3 or ark issues unlink 3, or write ADR-3 or '?3'\n",
      });
      expect(porcelain(repo)).toEqual(before);
    });
  });

  it("writes nothing, with a note, for a link that isn't there", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const before = porcelain(repo);
      const r = ark("unlink", "?1", "?5", "--json");
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, written: [] });
      expect(porcelain(repo)).toEqual(before);
    });
  });

  it("refuses a relation the unlinking event doesn't carry, and names those it does", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("unlink", "?1", "ADR-1", "--rel", "duplicate-of");
      expect(r.status).toBe(2);
      expect(r.stderr).toBe(
        "ark: error: unknown relation duplicate-of; issues can remove depends-on, part-of, relates-to and implements\n",
      );
    });
  });

  it("removes a stored link to a plan, which link can't write", async () => {
    await inCopy(f.repo, (ark, repo) => {
      // A log written by a later ark: `?1 relates-to plan:abcd1234`.
      const dir = join(repo.root, "docs/issues/events", f.issue.impl);
      const file = readdirSync(dir).find((n) => n.endsWith("-linked.yaml")) as string;
      const text = readFileSync(join(dir, file), "utf8")
        .replace(/^id: .*$/m, "id: 01M8M22JJ2W2ERKM88SZF1RYGR")
        .replace(/^at: .*$/m, "at: 2030-01-01T10:00:00Z")
        .replace(/^ {2}rel: .*$/m, "  rel: relates-to")
        .replace(/^ {2}to: .*$/m, "  to: plan:abcd1234");
      writeFileSync(join(dir, "20300101T100000Z-rygr-linked.yaml"), text);
      expect(ark("link", "?1", "plan:abcd1234").status).toBe(2);
      const r = ark("unlink", "?1", "plan:abcd1234", "--json");
      expect(r.status, r.stderr + r.stdout).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({ format: "issues-write/v1", ok: true });
      expect(unlinked(repo, f.issue.impl)[0]?.data).toMatchObject({
        rel: "relates-to",
        to: "plan:abcd1234",
      });
    });
  });

  it("refuses a decision, exits 2 and writes nothing (ARK-33)", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const before = porcelain(repo);
      for (const args of [
        ["unlink", "ADR-1", "ADR-2"],
        ["unlink", "ADR-1", "ADR-2", "--rel", "relates-to"],
        ["unlink", f.decision.base, `adr:${f.decision.old}`],
      ]) {
        const r = ark(...args);
        expect(r.status, args.join(" ")).toBe(2);
        expect(r.stdout).toBe("");
        expect(r.stderr).toBe(
          "ark: error: adr has no event that removes a link, so ADR-0001 can't be unlinked\n",
        );
      }
      const json = JSON.parse(ark("unlink", "ADR-1", "ADR-2", "--json").stdout);
      expect(json).toEqual({
        format: "ark-error/v1",
        error: {
          code: "usage",
          message: "adr has no event that removes a link, so ADR-0001 can't be unlinked",
        },
      });
      expect(porcelain(repo)).toEqual(before);
    });
  });

  it("refuses --root, which names one log", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("unlink", "?1", "ADR-1", "--root", "docs/issues");
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/^ark: error: ark unlink does not take --root/);
    });
  });

  it("is in --help", () => {
    const help = runArkCli(f.repo, ["unlink", "--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("Usage: ark unlink <from> <to> [--rel <rel>]");
    expect(runArkCli(f.repo, ["--help"]).stdout).toMatch(
      /^ {2}unlink +remove a link from a record$/m,
    );
  });
});
