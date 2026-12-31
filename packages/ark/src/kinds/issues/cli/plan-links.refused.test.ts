import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { cliRepo, runGit, runIssues, runJson } from "../test-support/cli.js";
import { IDS } from "../test-support/events.js";
import { connectMcp, structured, text } from "../test-support/mcp.js";
import { PLAN, planLinkFiles } from "../test-support/plan-links.js";

// ark-package/4.8: this version reads links to plans and writes none (ARK-58, ADR-0030).
const { A, B, C } = IDS;
const REFUSED = "is a plan; this version reads links to plans but does not write them yet";
const RELS = ["part-of", "relates-to", "depends-on", "implements"] as const;
// Targets as a person or an agent might write them, with and without a phase.
const TARGETS = [PLAN, `${PLAN}/w7ax`, "plan:session-views"];

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});
async function setup(): Promise<TempRepo> {
  const repo = await cliRepo(planLinkFiles());
  repos.push(repo);
  expect(runIssues(repo, ["init", "--commit"]).status).toBe(0);
  return repo;
}

/** Every event file of the log, so a test can show that a refusal wrote nothing. */
async function eventFiles(repo: TempRepo): Promise<string[]> {
  const root = join(repo.root, "docs/issues/events");
  const out: string[] = [];
  for (const dir of await readdir(root)) {
    for (const f of await readdir(join(root, dir))) out.push(`${dir}/${f}`);
  }
  return out.sort();
}
const status = (repo: TempRepo) => runGit(repo, ["status", "--porcelain"]).stdout;

describe("the CLI refuses a plan as a target", () => {
  it("on link, for every relation, with and without a phase, and writes nothing", async () => {
    const repo = await setup();
    const before = await eventFiles(repo);
    for (const rel of RELS) {
      for (const to of TARGETS) {
        const r = runIssues(repo, ["link", A, to, "--rel", rel]);
        expect({ rel, to, status: r.status }).toEqual({ rel, to, status: 2 });
        expect(r.stderr).toContain(`${to} ${REFUSED}`);
        expect(r.stdout).toBe("");
      }
    }
    expect(await eventFiles(repo)).toEqual(before);
    expect(status(repo)).toBe("");
  });

  it("on new --parent and --depends-on", async () => {
    const repo = await setup();
    const before = await eventFiles(repo);
    for (const flag of ["--parent", "--depends-on"]) {
      for (const to of TARGETS) {
        const r = runIssues(repo, [
          "new",
          "A task",
          "--section",
          "goal=G",
          "--section",
          "done=D",
          flag,
          to,
        ]);
        expect({ flag, to, status: r.status }).toEqual({ flag, to, status: 2 });
        expect(r.stderr).toContain(REFUSED);
      }
    }
    expect(await eventFiles(repo)).toEqual(before);
    expect(status(repo)).toBe("");
  });

  it("but still unlinks a link to a plan that is stored, as it is stored", async () => {
    const repo = await setup();
    const shown = runJson<{ references: { rel: string; to: string }[] }>(repo, ["show", C]);
    expect(shown.json.references.map((r) => [r.rel, r.to])).toEqual([["relates-to", PLAN]]);
    const r = runIssues(repo, ["unlink", C, PLAN, "--rel", "relates-to", "--commit"]);
    expect(r.status).toBe(0);
    expect(runJson<{ references: unknown[] }>(repo, ["show", C]).json.references).toEqual([]);
    expect(runIssues(repo, ["verify"]).status).toBe(0);
    // The commit names the plan, and not another log's issue.
    const message = runGit(repo, ["log", "-1", "--format=%B"]).stdout;
    expect(message).toContain(`from ${PLAN}`);
    expect(message).toContain(`relates-to ${PLAN}.`);
    expect(message).not.toContain("another log");
    // The parent of B is unlinked the same way, without --rel.
    expect(runIssues(repo, ["unlink", B, PLAN, "--commit"]).status).toBe(0);
    expect(runJson<{ issue: { parent: string | null } }>(repo, ["show", B]).json.issue.parent).toBe(
      null,
    );
  });

  it("says nothing is linked when a plan isn't, instead of refusing", async () => {
    const repo = await setup();
    const r = runIssues(repo, ["unlink", A, "plan:9zzzzzzz"]);
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).toContain("not linked");
  });
});

describe("what this build writes", () => {
  it("has no phase, no plan and no field that 0.12.0 doesn't know, whichever way it links", async () => {
    const repo = await setup();
    const before = new Set(await eventFiles(repo));
    const run = (...args: string[]) =>
      expect(runIssues(repo, [...args, "--commit"]).status).toBe(0);
    run(
      "new",
      "Child",
      "--section",
      "goal=G",
      "--section",
      "done=D",
      "--parent",
      A,
      "--depends-on",
      B,
    );
    run("link", C, A, "--rel", "part-of");
    run("link", C, B, "--rel", "relates-to");
    run("unlink", C, B, "--rel", "relates-to");
    const written = (await eventFiles(repo)).filter((f) => !before.has(f));
    expect(written.length).toBeGreaterThanOrEqual(4);
    for (const f of written) {
      const yaml = await readFile(join(repo.root, "docs/issues/events", f), "utf8");
      expect(yaml, f).not.toMatch(/phase|plan:/);
      const data = yaml.slice(yaml.indexOf("\ndata:"));
      const keys = [...data.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
      expect(
        keys.filter(
          (k) =>
            !["to", "rel", "title", "template", "template_version", "parent"].includes(k ?? ""),
        ),
        f,
      ).toEqual([]);
    }
  });
});

describe("the MCP tools refuse a plan as a target", () => {
  it("issues_link and issues_open, with and without a phase, and write nothing", async () => {
    const repo = await setup();
    const before = await eventFiles(repo);
    const { client, close } = await connectMcp(repo);
    try {
      for (const rel of RELS) {
        for (const to of TARGETS) {
          const res = await client.callTool({ name: "issues_link", arguments: { id: A, to, rel } });
          expect(res.isError, `${rel} ${to}`).toBe(true);
          expect(text(res)).toContain(REFUSED);
        }
      }
      for (const to of TARGETS) {
        for (const field of ["parent", "depends_on"] as const) {
          const args = {
            title: "A task",
            sections: { goal: "G", done: "D" },
            [field]: field === "parent" ? to : [to],
          };
          const res = await client.callTool({ name: "issues_open", arguments: args });
          expect(res.isError, `${field} ${to}`).toBe(true);
          expect(text(res)).toContain(REFUSED);
        }
      }
      // issues_unlink still removes a stored link to a plan.
      const unlinked = structured(
        await client.callTool({
          name: "issues_unlink",
          arguments: { id: C, to: PLAN, rel: "relates-to" },
        }),
      );
      expect(unlinked).toMatchObject({ ok: true });
    } finally {
      await close();
    }
    expect((await eventFiles(repo)).length).toBe(before.length + 1);
  });
});
