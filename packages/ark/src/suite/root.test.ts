import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { type Connection, connect, toolNames } from "../test-support/ark-mcp.js";
import { ark, dualRepo, ruleList, runAdr } from "../test-support/ark-suite.js";

const repos: TempRepo[] = [];
const open: Connection[] = [];
afterEach(async () => {
  for (const c of open.splice(0)) await c.close();
  for (const r of repos.splice(0)) await r.dispose();
});

const MOVED = "records/adr";
/** A repository whose decision log is at `records/adr`, which only `--root` finds, and an issue log. */
async function moved(): Promise<{ repo: TempRepo; decision: string }> {
  const d = await dualRepo();
  repos.push(d.repo);
  await mkdir(join(d.repo.root, "records"));
  await d.repo.git.run(["mv", "docs/adr", MOVED]);
  // A stray file in an event directory is a warning that only a run on that log reports.
  await d.repo.write(`${MOVED}/events/${d.decision}/notes.txt`, "x\n");
  await d.repo.stage(`${MOVED}/events/${d.decision}/notes.txt`);
  await d.repo.commit("chore: move the decisions");
  return { repo: d.repo, decision: d.decision };
}
const MESSAGE =
  'ark verify does not take --root: it acts on every log the repository has, and --root names one log; use ark adr verify --root <dir> or ark issues verify --root <dir>. To make ark verify and ark mcp see a log kept elsewhere, put `root = "<dir>"` under `[log]` in adr.toml or issues.toml at the repository root';

describe("--root without a kind", { timeout: 120_000 }, () => {
  it.each([
    [["verify", "--root", MOVED]],
    [["--root", MOVED, "verify"]],
    [["verify", `--root=${MOVED}`]],
  ])("is a usage error for `ark %s`, naming how to reach the log", async (args) => {
    const { repo } = await moved();
    expect(await ark(repo, args)).toEqual({
      code: 2,
      stdout: "",
      stderr: `ark: error: ${MESSAGE}\n`,
    });
  });

  it.each([
    ["index", ["index", "--check"]],
    ["sources", ["sources", "fetch"]],
    ["hooks", ["hooks", "run", "pre-commit"]],
    ["hooks", ["hooks", "trailers", "MSG"]],
  ])("is refused by ark %s too, before it looks at the repository", async (command, args) => {
    const { repo } = await moved();
    const r = await ark(repo, [...args, "--root", MOVED]);
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain(`ark ${command} does not take --root`);
    expect(r.stderr).toContain(
      `ark adr ${command} --root <dir> or ark issues ${command} --root <dir>`,
    );
    expect(r.stderr).toContain('`root = "<dir>"` under `[log]` in adr.toml or issues.toml');
  });

  it("is refused in an empty repository with the same guidance, and as ark-error/v1 with --json", async () => {
    const { repo } = await moved();
    await repo.git.run(["rm", "-rq", "docs", MOVED]);
    await repo.commit("chore: drop the logs");
    const r = await ark(repo, ["verify", "--root", MOVED, "--json"]);
    expect(r.code).toBe(2);
    expect(JSON.parse(r.stdout)).toEqual({
      format: "ark-error/v1",
      error: { code: "usage", message: MESSAGE },
    });
  });

  it("finds the log through a kind, and not without one, until the root config names it", async () => {
    const { repo } = await moved();
    // Through a kind, --root finds it, as it always did.
    const viaKind = runAdr(repo, ["verify", "--root", MOVED, "--json"]);
    expect(ruleList(viaKind.stdout)).toEqual(["identity/stray-file"]);
    expect((await ark(repo, ["adr", "verify", "--root", MOVED, "--json"])).stdout).toBe(
      viaKind.stdout,
    );

    // Without a config the suite commands see only the issue log, and so does the server.
    expect(ruleList((await ark(repo, ["verify", "--json"])).stdout)).toEqual([]);
    const before = await connect(repo, { transport: "memory" });
    open.push(before);
    const without = await toolNames(before.client);
    expect(without.some((n) => n.startsWith("issues_"))).toBe(true);
    expect(without.some((n) => n.startsWith("adr_"))).toBe(false);
    await before.close();
    open.length = 0;

    // The config at the repository root names the log: both see it.
    await writeFile(join(repo.root, "adr.toml"), `[log]\nroot = "${MOVED}"\n`);
    await repo.stage("adr.toml");
    await repo.commit("chore: name the decision log");
    const viaArk = await ark(repo, ["verify", "--json"]);
    expect(ruleList(viaArk.stdout)).toEqual(["identity/stray-file"]);
    expect(viaArk.stdout).toBe(viaKind.stdout);

    const after = await connect(repo, { transport: "memory" });
    open.push(after);
    const tools = await toolNames(after.client);
    expect(tools.some((n) => n.startsWith("adr_"))).toBe(true);
    expect(tools.some((n) => n.startsWith("issues_"))).toBe(true);
    const index = await after.client.readResource({ uri: "adr://index" });
    expect(JSON.stringify(index.contents)).toContain("Use Postgres");
  });
});
