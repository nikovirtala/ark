import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runArkCli } from "../test-support/ark-mcp.js";
import { commitCount, eventsOf, inCopy, lastCommit } from "../test-support/link-fixture.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark link` writes through the starting kind: its target forms, its commit options and its
// attribution (ARK-7, ARK-32). The built `ark` runs (`pnpm build` comes first).

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

describe("ark link: the prefix and source forms", { timeout: 60_000 }, () => {
  it("takes adr:<id>, adr:ADR-1 and adr:1 for a decision", async () => {
    for (const to of [`adr:${f.decision.base}`, "adr:ADR-1", "adr:1"]) {
      await inCopy(f.repo, (ark, repo) => {
        const r = ark("link", "?3", to, "--rel", "implements");
        expect(r.status, `${to}: ${r.stderr}`).toBe(0);
        const e = eventsOf(repo, "docs/issues/events", "linked").find(
          (x) => x.subject === f.issue.blocker,
        );
        expect(e?.data).toMatchObject({ to: `adr:${f.decision.base}` });
      });
    }
  });

  it("takes adr:<id> between decisions as the decision's own id", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const r = ark("link", "ADR-1", `adr:${f.decision.old}`, "--rel", "refines");
      expect(r.status, r.stderr).toBe(0);
      const e = eventsOf(repo, "docs/adr", "linked");
      expect(e).toHaveLength(1);
      expect(e[0]?.data).toMatchObject({ rel: "refines", to: f.decision.old });
    });
  });

  it("refuses adr:<id> under a relation that points at issues", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "?3", "adr:ADR-1", "--rel", "depends-on");
      expect(r.status).toBe(2);
      expect(r.stderr).toBe(
        "ark: error: depends-on from issues points at issues, and adr:ADR-1 is in adr; from issues to adr you can write implements\n",
      );
    });
  });
});

describe("ark link: commit, attribution and the command line", { timeout: 60_000 }, () => {
  it("records ARK_AGENT and ARK_ON_BEHALF_OF as the issue's own command does", async () => {
    await inCopy(
      f.repo,
      (ark, repo) => {
        const r = ark("link", "?3", "ADR-1", "--rel", "implements");
        expect(r.status, r.stderr).toBe(0);
        const e = eventsOf(repo, "docs/issues/events", "linked").find(
          (x) => x.subject === f.issue.blocker,
        );
        expect(e?.actor).toMatchObject({
          kind: "agent",
          agent: "kiro",
          on_behalf_of: "nikovirtala@users.noreply.github.com",
        });
      },
      { ARK_AGENT: "kiro", ARK_ON_BEHALF_OF: "nikovirtala@users.noreply.github.com" },
    );
  });

  it("stages with --no-commit and commits with --commit -m", async () => {
    await inCopy(f.repo, (ark, repo) => {
      const n = commitCount(repo);
      expect(ark("link", "?3", "ADR-1", "--rel", "implements", "--no-commit").status).toBe(0);
      expect(commitCount(repo)).toBe(n);
      const r = ark(
        "link",
        "?4",
        "ADR-1",
        "--rel",
        "implements",
        "--commit",
        "-m",
        "docs: link ?4",
      );
      expect(r.status, r.stderr).toBe(0);
      expect(commitCount(repo)).toBe(n + 1);
      expect(lastCommit(repo, "%s")).toBe("docs: link ?4");
    });
  });

  it("refuses -m without a commit, as the kinds do", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "?3", "ADR-1", "--rel", "implements", "-m", "x");
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/--message needs --commit/);
    });
  });

  it("refuses --root, which names one log, and --ref, which a write never takes", async () => {
    await inCopy(f.repo, (ark) => {
      const root = ark("link", "?3", "?1", "--root", "docs/issues");
      expect(root.status).toBe(2);
      expect(root.stdout).toBe("");
      expect(root.stderr).toMatch(/^ark: error: ark link does not take --root/);
      expect(ark("link", "?3", "?1", "--ref", "HEAD").status).toBe(2);
    });
  });

  it("writes an already-made link as nothing written, exit 0", async () => {
    await inCopy(f.repo, (ark) => {
      const r = ark("link", "?1", "ADR-1", "--rel", "implements", "--json");
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, written: [] });
    });
  });

  it("is in --help, and prints its help without loading kinds", () => {
    const help = runArkCli(f.repo, ["link", "--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("Usage: ark link <from> <to> [--rel <rel>]");
    expect(runArkCli(f.repo, ["help", "link"])).toEqual(help);
    expect(runArkCli(f.repo, ["--help"]).stdout).toMatch(
      /^ {2}link +link a record to a record of any kind$/m,
    );
    expect(runArkCli(f.repo, ["link"]).stderr).toMatch(/^ark: error: missing argument <from>/);
  });
});
