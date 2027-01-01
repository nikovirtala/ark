import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCopy, porcelain } from "../test-support/link-fixture.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark link` refuses what the starting kind doesn't declare (ARK-13) and every plan (ARK-58), with
// exit 2 and nothing written. The built `ark` runs (`pnpm build` comes first).

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

describe("ark link: what the starting kind declares (ARK-13)", { timeout: 60_000 }, () => {
  it.each([
    [
      "an undeclared relation of issues",
      ["link", "?3", "?1", "--rel", "refines"],
      "issues doesn't declare refines; a link from issues can write part-of, depends-on, relates-to and implements",
    ],
    [
      "duplicate-of, which closing sets",
      ["link", "?3", "?1", "--rel", "duplicate-of"],
      "issues doesn't declare duplicate-of; a link from issues can write part-of, depends-on, relates-to and implements",
    ],
    [
      "implements from a decision",
      ["link", "ADR-1", "ADR-2", "--rel", "implements"],
      "adr doesn't declare implements; a link from adr can write relates-to, refines and depends-on",
    ],
    [
      "supersedes, which proposing sets",
      ["link", "ADR-1", "ADR-2", "--rel", "supersedes"],
      "adr doesn't declare supersedes; a link from adr can write relates-to, refines and depends-on",
    ],
    [
      "a decision related to an issue",
      ["link", "ADR-1", "?1"],
      "relates-to from adr points at adr, and '?1' is in issues; adr declares no relation toward issues",
    ],
    [
      "an issue that depends on a decision",
      ["link", "?3", "ADR-1", "--rel", "depends-on"],
      "depends-on from issues points at issues, and ADR-0001 is in adr; from issues to adr you can write implements",
    ],
    [
      "an issue that implements an issue",
      ["link", "?3", "?1", "--rel", "implements"],
      "implements from issues points at adr, and '?1' is in issues; from issues to issues you can write part-of, depends-on and relates-to",
    ],
    [
      "a decision that an issue ties with a prefix of the wrong kind",
      ["link", "ADR-1", "adr:ADR-2", "--rel", "implements"],
      "adr doesn't declare implements; a link from adr can write relates-to, refines and depends-on",
    ],
  ])("refuses %s, exits 2 and writes nothing", async (_name, args, message) => {
    await inCopy(f.repo, (ark, repo) => {
      const before = porcelain(repo);
      const r = ark(...args);
      expect(r).toEqual({ status: 2, stdout: "", stderr: `ark: error: ${message}\n` });
      expect(porcelain(repo)).toEqual(before);
    });
  });

  it("refuses an unknown target, and says where it looked", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "?3", "99", "--rel", "implements");
      expect(r.status).toBe(2);
      expect(r.stderr).toBe(
        "ark: error: unknown ref 99: no record in adr has that id, number or name\n",
      );
    });
  });

  it("refuses a source of the wrong kind, as the kind's own command does for a missing one", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "?3", "other:abcd1234", "--rel", "depends-on");
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/unknown source other/);
    });
  });
});

describe("ark link: a plan is read and never written (ARK-58)", { timeout: 60_000 }, () => {
  const TARGETS = ["plan:abcd1234", "plan:abcd1234/w7ax", "plan:session-views"];
  const RELS = ["part-of", "relates-to", "depends-on", "implements"];
  it.each(TARGETS.flatMap((t) => RELS.map((r) => [t, r] as const)))(
    "refuses %s under %s and writes nothing",
    async (to, rel) => {
      await inCopy(f.repo, (ark, repo) => {
        const before = porcelain(repo);
        const r = ark("link", "?3", to, "--rel", rel);
        expect(r.status).toBe(2);
        expect(r.stdout).toBe("");
        expect(r.stderr).toBe(
          `ark: error: ${to} is a plan; this version reads links to plans but does not write them yet\n`,
        );
        expect(porcelain(repo)).toEqual(before);
      });
    },
  );

  it("refuses a plan from a decision too", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "ADR-1", "plan:abcd1234");
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/plan:abcd1234 is a plan/);
    });
  });

  it("refuses a target with a part, in the prefix form", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const before = porcelain(repo);
      const r = ark("link", "?3", "adr:ADR-1/2", "--rel", "implements");
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/names a part of a record; no relation keeps a part yet/);
      expect(porcelain(repo)).toEqual(before);
    });
  });
});
