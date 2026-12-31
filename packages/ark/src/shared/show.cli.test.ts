import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runArkCli } from "../test-support/ark-mcp.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark show` as a person runs it: the refs it takes, the text it prints and how it refuses. The
// built `ark` runs, as the other CLI tests of this package do (`pnpm build` comes first).

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

const ark = (...args: string[]) => runArkCli(f.repo, args);
const lines = (s: string) => s.split("\n");

describe("ark show: the refs", { timeout: 60_000 }, () => {
  it.each([
    ["an id", () => f.decision.base, "ADR-0001"],
    ["ADR-1", () => "ADR-1", "ADR-0001"],
    ["ADR-0001", () => "ADR-0001", "ADR-0001"],
    ["adr-1", () => "adr-1", "ADR-0001"],
  ])("shows a decision by %s", (_name, ref, display) => {
    const r = ark("show", ref());
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    expect(lines(r.stdout)[0]).toBe(`${display} (${f.decision.base}) · accepted`);
  });

  it.each([
    ["an id", () => f.issue.impl],
    ["?1", () => "?1"],
  ])("shows an issue by %s", (_name, ref) => {
    const r = ark("show", ref());
    expect(r.status).toBe(0);
    expect(lines(r.stdout)[0]).toBe(`?1 (${f.issue.impl}) · open`);
  });

  it("shows the record that a bare number names when only one kind has it", () => {
    // There are four decisions and seven issues.
    const r = ark("show", "5");
    expect(r.status).toBe(0);
    expect(lines(r.stdout)[0]).toBe(`?5 (${f.issue.canonical}) · open`);
  });

  it("refuses a bare number that two kinds have, lists both, and shows nothing", () => {
    const r = ark("show", "1");
    expect(r).toEqual({
      status: 2,
      stdout: "",
      stderr:
        "ark: error: 1 matches ADR-0001 and ?1; run ark adr show 1 or ark issues show 1, or write ADR-1 or '?1'\n",
    });
  });

  it("writes the refusal as ark-error/v1 with --json", () => {
    const r = ark("show", "1", "--json");
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout)).toEqual({
      format: "ark-error/v1",
      error: {
        code: "usage",
        message:
          "1 matches ADR-0001 and ?1; run ark adr show 1 or ark issues show 1, or write ADR-1 or '?1'",
      },
    });
  });

  it.each([
    ["adr", "ADR-0001"],
    ["issues", "?1"],
  ])("lets --kind %s choose between the two", (kind, display) => {
    const r = ark("show", "1", "--kind", kind);
    expect(r.status).toBe(0);
    expect(lines(r.stdout)[0]).toContain(display);
  });

  it("takes flags before the command, as the other commands do", () => {
    expect(ark("--json", "show", "ADR-1").stdout).toBe(ark("show", "ADR-1", "--json").stdout);
  });

  it.each([
    [["show", "zzzzzzzz"], "unknown ref zzzzzzzz: no record has that id, number or name"],
    [["show", "99"], "unknown ref 99: no record has that id, number or name"],
    [
      ["show", "12", "--kind", "adr"],
      "unknown ref 12: no record in adr has that id, number or name",
    ],
    [["show", "1", "--kind", "plan"], "unknown kind plan; this repository has adr and issues"],
    [
      ["show", "x:y"],
      "x:y is in another log; cross-log references aren't supported yet in a shared verb",
    ],
  ])("exits 2 for `ark %s`", (args, message) => {
    const r = ark(...args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toBe(`ark: error: ${message}\n`);
  });

  it("exits 2 without a ref, with two, and with an option it doesn't take", () => {
    expect(ark("show").stderr).toMatch(/^ark: error: missing argument <ref>; usage: ark show /);
    expect(ark("show", "a", "b").stderr).toMatch(/^ark: error: unexpected argument "b"/);
    expect(ark("show", "a", "--bogus").stderr).toMatch(/^ark: error: Unknown option '--bogus'/);
    for (const args of [["show"], ["show", "a", "b"], ["show", "a", "--bogus"]]) {
      expect(ark(...args).status).toBe(2);
    }
  });

  it("refuses --root, which names one log, and says how to name one", () => {
    for (const args of [
      ["show", "ADR-1", "--root", "docs/adr"],
      ["--root", "docs/adr", "show", "ADR-1"],
    ]) {
      const r = ark(...args);
      expect(r.status, args.join(" ")).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toBe(
        "ark: error: ark show does not take --root: it reads every log the repository has, and --root names one log; use `ark adr show --root …` or `ark issues show --root …`\n",
      );
    }
  });

  it("exits 2 in a repository with no kind, naming the commands that start one", async () => {
    const { createTempRepo } = await import("@nikovirtala/ledger/testing");
    const empty = await createTempRepo({ files: { "README.md": "x\n" } });
    try {
      const r = runArkCli(empty, ["show", "1"]);
      expect(r.status).toBe(2);
      expect(r.stderr).toBe(
        "ark: error: this repository has no adr or issues log; start one with ark adr init and ark issues init\n",
      );
    } finally {
      await empty.dispose();
    }
  });
});

describe("ark show: the text", { timeout: 60_000 }, () => {
  // The state header comes first, so a reader sees that the record isn't the place to work.
  it.each([
    ["SUPERSEDED", () => f.decision.old, "ADR-0002", "superseded", /^SUPERSEDED by ADR-0003 /],
    ["DEPRECATED", () => f.decision.deprecated, "ADR-0004", "deprecated", /^DEPRECATED on /],
    [
      "DUPLICATE",
      () => f.issue.dup,
      "?6",
      "closed",
      /^DUPLICATE of \?5 \(open\)\. Track work on \?5/,
    ],
    [
      "BLOCKED",
      () => f.issue.blocked,
      "?4",
      "open",
      /^BLOCKED by \?3 \(open\)\. Finish it first\./,
    ],
    [
      "CLOSED",
      () => f.issue.done,
      "?7",
      "closed",
      /^CLOSED on \d{4}-\d{2}-\d{2} as done: Runbook written\.$/,
    ],
  ])("leads with the %s header", (_word, id, display, state, warning) => {
    const r = ark("show", id());
    expect(r.status).toBe(0);
    const [line, second] = lines(r.stdout);
    expect(line).toBe(`${display} (${id()}) · ${state}`);
    expect(second).toMatch(warning);
  });

  it("lists on a decision the issues that implement it", () => {
    const r = ark("show", "ADR-1");
    const links = r.stdout.slice(r.stdout.indexOf("Links:"));
    expect(links).toMatch(
      /^Links:\n {2}implemented by {2}\?1 Install Postgres \(open\)\n {2}implemented by {2}\?2 Migrate the schema \(open\)\n$/,
    );
  });

  it("lists on an issue the decision it implements, and what it depends on and blocks", () => {
    expect(ark("show", f.issue.impl).stdout).toContain(
      "  implements  ADR-0001 Use Postgres (accepted)\n",
    );
    expect(ark("show", f.issue.blocked).stdout).toContain(
      "  depends-on  ?3 Provision the host (open)\n",
    );
    expect(ark("show", f.issue.blocker).stdout).toContain(
      "  required by  ?4 Deploy the service (open)\n",
    );
  });

  it("shows a supersession once, from either side, and doesn't point a record at itself", () => {
    const links = (id: string) => {
      const out = ark("show", id).stdout;
      return out.slice(out.indexOf("Links:"));
    };
    expect(links(f.decision.old)).toBe("Links:\n  superseded-by  ADR-0003 Use queues (accepted)\n");
    expect(links(f.decision.newer)).toBe("Links:\n  supersedes  ADR-0002 Use cron (superseded)\n");
  });

  it("prints the kind's own text before the links, and nothing after a record with none", () => {
    const issue = ark("show", f.issue.second);
    expect(issue.stdout).toContain("Comments:\n");
    expect(lines(issue.stdout).indexOf("Comments:")).toBeLessThan(
      lines(issue.stdout).indexOf("Links:"),
    );
    expect(ark("show", f.issue.done).stdout).not.toMatch(/^Links:$/m);
  });

  it("takes --history, --no-comments, --comments and --commits", () => {
    const comment = "Needs the new schema.";
    expect(ark("show", f.issue.second).stdout).toContain(comment);
    expect(ark("show", f.issue.second, "--comments").stdout).toContain(comment);
    expect(ark("show", f.issue.second, "--no-comments").stdout).not.toContain(comment);
    expect(ark("show", f.issue.second, "--history").stdout).toMatch(
      /^History:\n {2}\S+ opened by /m,
    );
    expect(ark("show", f.issue.second, "--commits").stdout).toMatch(
      /^Commits:\n {2}[0-9a-f]{7,} /m,
    );
    expect(ark("show", f.decision.base, "--history").stdout).toMatch(/^History:\n/m);
  });

  it("reads the logs as of --ref: before the links, a decision had no implementers", () => {
    expect(ark("show", "ADR-1", "--ref", f.before).stdout).not.toContain("implemented by");
    expect(ark("show", "ADR-1", "--ref", "HEAD").stdout).toContain("implemented by");
    const r = ark("show", "ADR-1", "--ref", "no-such-ref");
    expect(r.status).toBe(2);
  });
});
