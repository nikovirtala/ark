import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  ark,
  type DualRepo,
  dualRepo,
  failOn,
  runAdr,
  runIssues,
  strayFile,
} from "../test-support/ark-suite.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function dual(o: Parameters<typeof dualRepo>[0] = {}): Promise<DualRepo> {
  const d = await dualRepo(o);
  repos.push(d.repo);
  return d;
}
const git = async (r: TempRepo, ...args: string[]): Promise<string> =>
  Buffer.from((await r.git.run(args)).stdout).toString("utf8");

/** Stages a note on the decision and a comment on the issue, which `--no-commit` leaves staged. */
function stageEvents(d: DualRepo): void {
  expect(
    runAdr(d.repo, ["note", d.decision, "Checked against the plan.", "--no-commit"]).status,
  ).toBe(0);
  expect(runIssues(d.repo, ["comment", d.issue, "Started on it.", "--no-commit"]).status).toBe(0);
}

describe("ark hooks trailers", { timeout: 120_000 }, () => {
  it("gives a commit that stages events of both logs the trailers the two kinds give it", async () => {
    const d = await dual();
    stageEvents(d);
    const text = "docs: note and comment\n";
    const a = join(d.repo.root, "MSG-ARK");
    const b = join(d.repo.root, "MSG-KINDS");
    await writeFile(a, text);
    await writeFile(b, text);
    const viaArk = await ark(d.repo, ["hooks", "trailers", a]);
    expect(viaArk).toEqual({ code: 0, stdout: "", stderr: "" });
    expect(runAdr(d.repo, ["hooks", "trailers", b]).status).toBe(0);
    expect(runIssues(d.repo, ["hooks", "trailers", b]).status).toBe(0);
    const message = await readFile(a, "utf8");
    expect(message).toBe(await readFile(b, "utf8"));
    expect(message).toBe(
      `${text}\nADR: ${d.decision}\nADR-Event: noted\nIssue: ${d.issue}\nIssue-Event: commented\n`,
    );
  });

  it("is idempotent: a second run adds nothing", async () => {
    const d = await dual();
    stageEvents(d);
    const file = join(d.repo.root, "MSG");
    await writeFile(file, "docs: both\n");
    await ark(d.repo, ["hooks", "trailers", file]);
    const once = await readFile(file, "utf8");
    expect((await ark(d.repo, ["hooks", "trailers", file])).code).toBe(0);
    expect(await readFile(file, "utf8")).toBe(once);
  });

  it("adds the current issue and warns about a `fixes` that closes nothing, as issues does", async () => {
    const d = await dual();
    expect(
      runAdr(d.repo, ["note", d.decision, "Only a decision here.", "--no-commit"]).status,
    ).toBe(0);
    expect(runIssues(d.repo, ["work", d.issue]).status).toBe(0);
    const text = `docs: note\n\nfixes ?1\n`;
    const a = join(d.repo.root, "MSG-ARK");
    const b = join(d.repo.root, "MSG-KINDS");
    await writeFile(a, text);
    await writeFile(b, text);
    const viaArk = await ark(d.repo, ["hooks", "trailers", a]);
    runAdr(d.repo, ["hooks", "trailers", b]);
    const viaIssues = runIssues(d.repo, ["hooks", "trailers", b]);
    expect(await readFile(a, "utf8")).toBe(await readFile(b, "utf8"));
    expect(await readFile(a, "utf8")).toContain(`ADR: ${d.decision}\nADR-Event: noted\n`);
    expect(await readFile(a, "utf8")).toContain(`Issue: ${d.issue}`);
    expect(viaIssues.stderr).toMatch(
      /the message says "fixes \?1", but \?1 has no staged closed event/,
    );
    expect(viaArk.stderr).toBe(viaIssues.stderr.replaceAll("issues: warning:", "ark: warning:"));
  });

  it("leaves a message that already has an event trailer, and says what it did in JSON", async () => {
    const d = await dual();
    stageEvents(d);
    const file = join(d.repo.root, "MSG");
    await writeFile(
      file,
      `docs: own\n\nADR: ${d.decision}\nADR-Event: noted\nIssue-Event: commented\n`,
    );
    const before = await readFile(file, "utf8");
    const r = await ark(d.repo, ["hooks", "trailers", file, "--json"]);
    expect(r.code).toBe(0);
    expect(await readFile(file, "utf8")).toBe(before);
    expect(JSON.parse(r.stdout)).toEqual({
      format: "ark-hooks/v1",
      action: "trailers",
      trailers: [],
      logs: [
        { kind: "adr", format: "adr-hooks/v1", trailers: [] },
        { kind: "issues", format: "issues-hooks/v1", trailers: [] },
      ],
    });
  });

  it("exits 2 for a missing argument or file, and with no log", async () => {
    const d = await dual();
    expect((await ark(d.repo, ["hooks", "trailers"])).stderr).toBe(
      "ark: error: missing argument <message-file>; usage: ark hooks run pre-commit | trailers <message-file>\n",
    );
    expect((await ark(d.repo, ["hooks", "trailers", "NO_SUCH_MSG"])).code).toBe(2);
    await git(d.repo, "rm", "-rq", "docs");
    expect((await ark(d.repo, ["hooks", "trailers", "NO_SUCH_MSG"])).stderr).toContain(
      "this repository has no adr or issues log; start one with ark adr init and ark issues init",
    );
  });
});

describe("ark hooks run pre-commit", { timeout: 120_000 }, () => {
  it("passes a commit of clean events of both logs, silently", async () => {
    const d = await dual();
    stageEvents(d);
    expect(await ark(d.repo, ["hooks", "run", "pre-commit"])).toEqual({
      code: 0,
      stdout: "",
      stderr: "",
    });
    const json = await ark(d.repo, ["hooks", "run", "pre-commit", "--json"]);
    expect(JSON.parse(json.stdout)).toEqual({
      format: "ledger-findings/v1",
      ok: true,
      summary: { errors: 0, warnings: 0 },
      findings: [],
    });
  });

  it("stops a commit that tampers with an event of either log, and reports the other's findings too", async () => {
    const d = await dual({ adr: failOn("warning"), issues: failOn("error") });
    stageEvents(d);
    // A stray file staged in each log: a warning, which only adr fails on.
    for (const [root, id] of [
      ["docs/adr", d.decision],
      ["docs/issues", d.issue],
    ] as const) {
      await d.repo.write(strayFile(root, id), "x\n");
      await d.repo.stage(strayFile(root, id));
    }
    const r = await ark(d.repo, ["hooks", "run", "pre-commit", "--json"]);
    expect(r.code).toBe(1);
    const doc = JSON.parse(r.stdout) as {
      ok: boolean;
      summary: unknown;
      findings: { rule: string; kind: string }[];
    };
    expect(doc.ok).toBe(false);
    expect(doc.findings.map((f) => [f.rule, f.kind]).sort()).toEqual([
      ["identity/stray-file", "decision"],
      ["identity/stray-file", "issue"],
    ]);
    const text = await ark(d.repo, ["hooks", "run", "pre-commit"]);
    expect(text.code).toBe(1);
    expect(text.stdout).toMatch(/0 errors, 2 warnings\n$/);
    // As each kind's hook judges it.
    expect(runAdr(d.repo, ["hooks", "run", "pre-commit"]).status).toBe(1);
    expect(runIssues(d.repo, ["hooks", "run", "pre-commit"]).status).toBe(0);
  });

  it("rejects a tampered event of the second log, though the first passes", async () => {
    const d = await dual();
    const files = (await git(d.repo, "ls-files", `docs/issues/events/${d.issue}`)).split("\n");
    const event = files.find((f) => f.endsWith(".yaml")) ?? "";
    await appendFile(join(d.repo.root, event), "# tampered\n");
    await git(d.repo, "add", event);
    const r = await ark(d.repo, ["hooks", "run", "pre-commit"]);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("[append-only/modified]");
  });

  it("brings each committed index up to date in the commit, as each kind's hook does", async () => {
    const config = '[log]\nindex = "committed"\n\n[hooks]\nindex = "stage"\n';
    const d = await dual({ adr: config, issues: config });
    stageEvents(d);
    // Both indexes are staged out of date, as an editor or a merge can leave them.
    for (const root of ["docs/adr", "docs/issues"]) {
      await d.repo.write(`${root}/index.md`, "stale\n");
      await d.repo.stage(`${root}/index.md`);
    }
    const r = await ark(d.repo, ["hooks", "run", "pre-commit"]);
    expect(r.code).toBe(0);
    for (const root of ["docs/adr", "docs/issues"]) {
      const staged = await git(d.repo, "show", `:${root}/index.md`);
      expect(staged).not.toContain("stale");
      expect(staged.length).toBeGreaterThan(20);
    }
    // Nothing left for the kinds' own hooks to change.
    const before = await git(d.repo, "diff", "--cached");
    expect(runAdr(d.repo, ["hooks", "run", "pre-commit"]).status).toBe(0);
    expect(runIssues(d.repo, ["hooks", "run", "pre-commit"]).status).toBe(0);
    expect(await git(d.repo, "diff", "--cached")).toBe(before);
  });

  it("exits 2 for what it doesn't run, and with no log", async () => {
    const d = await dual();
    expect((await ark(d.repo, ["hooks", "run", "pre-push"])).stderr).toBe(
      "ark: error: ark hooks run supports pre-commit\n",
    );
    expect((await ark(d.repo, ["hooks", "run"])).code).toBe(2);
    expect((await ark(d.repo, ["hooks", "nope"])).stderr).toMatch(/unknown hooks action "nope"/);
    expect((await ark(d.repo, ["hooks", "run", "pre-commit", "--ref", "HEAD"])).stderr).toBe(
      "ark: error: hooks does not take --ref; it works on the work tree\n",
    );
    await git(d.repo, "rm", "-rq", "docs");
    expect((await ark(d.repo, ["hooks", "run", "pre-commit"])).stderr).toContain(
      "this repository has no adr or issues log",
    );
  });
});

describe("ark hooks install, uninstall and print", { timeout: 120_000 }, () => {
  it.each(["install", "uninstall", "print"])(
    "refuses %s until phase 5, naming each kind's own",
    async (action) => {
      const d = await dual();
      const r = await ark(d.repo, [
        "hooks",
        action,
        ...(action === "print" ? ["--manager", "husky"] : []),
      ]);
      expect(r).toEqual({
        code: 2,
        stdout: "",
        stderr: `ark: error: ark hooks ${action} is not built yet (ark-package phase 5): use ark adr hooks ${action} and ark issues hooks ${action}, which register that log's hooks\n`,
      });
      // Nothing was written.
      expect(await git(d.repo, "status", "--porcelain")).toBe("");
    },
  );
});
