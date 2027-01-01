import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runArkCli } from "../test-support/ark-mcp.js";
import { type ForFixture, forRepo } from "../test-support/for-fixture.js";

// `ark for` as a person runs it: the text it prints and how it refuses. The built `ark` runs, as
// the other CLI tests of this package do (`pnpm build` comes first).

let f: ForFixture;
beforeAll(async () => {
  f = await forRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

const ark = (...args: string[]) => runArkCli(f.repo, args);

describe("ark for: the text", { timeout: 60_000 }, () => {
  it("lists every record of every kind that governs a path, and how it matched", () => {
    const r = ark("for", "src/b.ts");
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    expect(r.stdout).toBe(
      [
        "src/b.ts",
        `  ADR-0001 (${f.decision.wide}) · accepted · Use Postgres`,
        "    via glob src/*.ts",
        `  ADR-0003 (${f.decision.newer}) · accepted · Use queues`,
        "    via glob src/b.ts",
        `  ?1 (${f.issue.wide}) · open · Install Postgres`,
        "    via glob src/*.ts",
        `  ?2 (${f.issue.blocked}) · open · Migrate the schema`,
        "    via glob src/b.ts",
        "    BLOCKED by ?1 (open). Finish it first.",
        "",
      ].join("\n"),
    );
  });

  it("shows a state warning under the record, and the anchors that matched", () => {
    const r = ark("for", "src/a.ts");
    expect(r.stdout).toContain(
      `  ADR-0002 (${f.decision.old}) · superseded · Use cron\n    via glob src/a.ts\n    SUPERSEDED by ADR-0003`,
    );
    expect(r.stdout).toContain(
      `  ADR-0003 (${f.decision.newer}) · accepted · Use queues\n    via anchor line 1\n`,
    );
    expect(r.stdout).toContain(
      `  ?4 (${f.issue.anchored}) · open · Rotate the keys\n    via anchor line 2\n`,
    );
  });

  it("says `no records`, and marks a path that isn't tracked", () => {
    expect(ark("for", "README.md", "lib/x.ts").stdout).toBe(
      "README.md\n  no records\nlib/x.ts (untracked)\n  no records\n",
    );
  });

  it("lists the anchors that name no record, with their keyword, line and reason", () => {
    const out = ark("for", "src/d.ts").stdout;
    expect(out).toContain("  unresolved: adr:zzzzzzzz (line 1, not in this log)\n");
    expect(out).toContain("  unresolved: issue:yyyyyyyy (line 2, not in this log)\n");
  });

  it("leaves out a closed issue that an anchor names, until --all", () => {
    expect(ark("for", "src/c.ts").stdout).not.toContain("Write the runbook");
    const all = ark("for", "src/c.ts", "--all").stdout;
    expect(all).toContain(
      `  ?3 (${f.issue.done}) · closed · Write the runbook\n    via anchor line 1\n`,
    );
    expect(all).toContain("    CLOSED on ");
  });

  it("lists the paths in the order asked, each with its own records", () => {
    const out = ark("for", "src/c.ts", "README.md", "src/b.ts").stdout;
    const heads = out.split("\n").filter((l) => !l.startsWith(" "));
    expect(heads).toEqual(["src/c.ts", "README.md", "src/b.ts", ""]);
  });

  it.each([
    [["src/a.ts", "src/a.ts"], ["src/a.ts"]],
    [
      ["src/a.ts", "src/b.ts", "src/a.ts"],
      ["src/a.ts", "src/b.ts"],
    ],
    [["./src/a.ts", "src/a.ts"], ["src/a.ts"]],
    [
      ["src/a.ts", "src/b.ts", "src/a.ts", "nope"],
      ["src/a.ts", "src/b.ts", "nope (untracked)"],
    ],
  ])("looks a path given more than once up once: %j", (paths, heads) => {
    const out = ark("for", ...paths).stdout;
    expect(out.split("\n").filter((l) => l !== "" && !l.startsWith(" "))).toEqual(heads);
    expect(out).not.toMatch(/^\n|\n\n/);
    const single = ark("for", ...new Set(paths.map((p) => p.replace("./", "")))).stdout;
    expect(out).toBe(single);
  });

  it("narrows to one kind with --kind", () => {
    const adr = ark("for", "src/b.ts", "--kind", "adr").stdout;
    expect(adr).toContain("ADR-0003");
    expect(adr).not.toContain("?2");
    const issues = ark("for", "src/d.ts", "--kind", "issues").stdout;
    expect(issues).toContain("issue:yyyyyyyy");
    expect(issues).not.toContain("adr:zzzzzzzz");
  });

  it("reads the logs and the paths as of --ref", () => {
    const now = ark("for", "src/a.ts", "--kind", "adr").stdout;
    const then = ark("for", "src/a.ts", "--kind", "adr", "--ref", f.before).stdout;
    expect(now).toContain("via anchor line 1");
    expect(then).not.toContain("via anchor");
    expect(then).toContain("ADR-0001");
  });
});

describe("ark for: refusals", { timeout: 60_000 }, () => {
  it.each([
    [["for", "src"], "src is a directory; adr for takes file paths"],
    [["for", "../outside.ts"], "../outside.ts is outside the repository"],
    [
      ["for", "src/a.ts", "--kind", "plan"],
      "unknown kind plan; this repository has adr and issues",
    ],
  ])("exits 2 for `ark %s`", (args, message) => {
    const r = ark(...args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain(`ark: error: ${message}`);
  });

  it("exits 2 without a path, with more than 100, and with an option it doesn't take", () => {
    expect(ark("for").stderr).toMatch(/^ark: error: missing argument <path>; usage: ark for /);
    const many = ark("for", ...Array.from({ length: 101 }, (_, i) => `src/${i}.ts`));
    expect(many.status).toBe(2);
    expect(many.stderr).toMatch(/^ark: error: unexpected argument/);
    expect(ark("for", "src/a.ts", "--bogus").status).toBe(2);
  });

  it("refuses --root, which names one log, and says how to name one", () => {
    for (const args of [
      ["for", "src/a.ts", "--root", "docs/adr"],
      ["--root", "docs/adr", "for", "src/a.ts"],
    ]) {
      const r = ark(...args);
      expect(r.status, args.join(" ")).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("ark for does not take --root");
      expect(r.stderr).toContain("ark adr for --root");
      expect(r.stderr).toContain("ark issues for --root");
    }
  });

  it("writes the refusal as ark-error/v1 with --json", () => {
    const r = ark("for", "src", "--json");
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout)).toMatchObject({
      format: "ark-error/v1",
      error: { code: "usage" },
    });
  });
});
