import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  ark,
  cliRepo,
  decisionSource,
  dualRepo,
  issueSource,
  runAdr,
  runIssues,
  seedDecision,
  sourceEntry,
} from "../test-support/ark-suite.js";

const repos: TempRepo[] = [];
afterEach(async () => {
  for (const r of repos.splice(0)) await r.dispose();
});

/** Two source repositories, one holding a decision log and one an issue log, and a consumer of both. */
async function fixtures(o: { adr?: string; issues?: string } = {}) {
  const platform = await decisionSource(["Use Aurora"]);
  const tracker = await issueSource(["Provide the API"]);
  repos.push(platform.src, platform.bare, tracker.src, tracker.bare);
  const d = await dualRepo({
    adr: `${sourceEntry("platform", platform.url, "adr")}${o.adr ?? ""}`,
    issues: `${sourceEntry("tracker", tracker.url, "issues")}${o.issues ?? ""}`,
  });
  repos.push(d.repo);
  const short = async (r: TempRepo) => ((await r.git.resolveCommit("HEAD")) ?? "").slice(0, 12);
  return {
    d,
    platform,
    tracker,
    platformAt: await short(platform.src),
    trackerAt: await short(tracker.src),
  };
}

describe("ark sources fetch", { timeout: 120_000 }, () => {
  it("fetches the sources of every log, in the order of the kinds", async () => {
    const f = await fixtures();
    const r = await ark(f.d.repo, ["sources", "fetch"]);
    expect(r).toEqual({
      code: 0,
      stdout: `fetched platform (main) at ${f.platformAt}\nfetched tracker (main) at ${f.trackerAt}\n`,
      stderr: "",
    });
    // The logs read them from the cache now.
    const verify = JSON.parse((await ark(f.d.repo, ["verify", "--json"])).stdout) as {
      sources: { name: string; commit: string; fetched: boolean }[];
    };
    expect(verify.sources.map((s) => [s.name, s.commit.slice(0, 12), s.fetched])).toEqual([
      ["platform", f.platformAt, false],
      ["tracker", f.trackerAt, false],
    ]);
  });

  it("fetches only the sources it is named", async () => {
    const f = await fixtures();
    expect((await ark(f.d.repo, ["sources", "fetch", "tracker"])).stdout).toBe(
      `fetched tracker (main) at ${f.trackerAt}\n`,
    );
    expect((await ark(f.d.repo, ["sources", "fetch", "tracker", "platform"])).stdout).toBe(
      `fetched platform (main) at ${f.platformAt}\nfetched tracker (main) at ${f.trackerAt}\n`,
    );
  });

  it("fetches a source that two logs configure alike once", async () => {
    const f = await fixtures();
    // A second consumer whose two configs name the same source.
    const d = await dualRepo({
      adr: sourceEntry("platform", f.platform.url, "adr"),
      issues: sourceEntry("platform", f.platform.url, "adr"),
    });
    repos.push(d.repo);
    const r = await ark(d.repo, ["sources", "fetch"]);
    expect(r.code).toBe(0);
    expect(r.stdout.split("\n").filter((l) => l !== "")).toEqual([
      `fetched platform (main) at ${f.platformAt}`,
    ]);
    const json = JSON.parse((await ark(d.repo, ["sources", "fetch", "--json"])).stdout) as {
      format: string;
      sources: unknown[];
    };
    expect(json.format).toBe("ark-sources/v1");
    expect(json.sources).toHaveLength(1);
  });

  it("prints a JSON document of what it fetched, with what no log reads as skipped", async () => {
    const f = await fixtures();
    const r = await ark(f.d.repo, ["sources", "fetch", "--json"]);
    expect(JSON.parse(r.stdout)).toEqual({
      format: "ark-sources/v1",
      sources: [
        { name: "platform", kind: "adr", ref: "main", commit: expect.any(String), fetched: true },
        { name: "tracker", kind: "issues", ref: "main", commit: expect.any(String), fetched: true },
      ],
      skipped: [],
      notes: [],
    });
  });

  it("exits 2 for a source no log configures, naming the sources there are", async () => {
    const f = await fixtures();
    expect(await ark(f.d.repo, ["sources", "fetch", "nope"])).toEqual({
      code: 2,
      stdout: "",
      stderr: "ark: error: unknown source nope; the sources are platform, tracker\n",
    });
    expect(runAdr(f.d.repo, ["sources", "fetch", "nope"]).stderr).toBe(
      "adr: error: unknown source nope; the sources are platform\n",
    );
    const none = await dualRepo();
    repos.push(none.repo);
    expect((await ark(none.repo, ["sources", "fetch", "nope"])).stderr).toBe(
      "ark: error: unknown source nope; there are no sources\n",
    );
  });

  it("checks the action and the names as a kind does", async () => {
    const d = await dualRepo();
    repos.push(d.repo);
    for (const [args, message] of [
      [["sources"], "missing argument <fetch>; usage: ark sources fetch [<name>…]"],
      [["sources", "pull"], 'unknown sources action "pull"; use fetch'],
      [
        ["sources", "fetch", "Bad Name"],
        "source names must match ^[a-z][a-z0-9-]{0,31}$: Bad Name",
      ],
    ] as const) {
      expect(await ark(d.repo, [...args])).toEqual({
        code: 2,
        stdout: "",
        stderr: `ark: error: ${message}\n`,
      });
    }
    expect((await ark(d.repo, ["sources", "fetch", "--ref", "HEAD"])).stderr).toBe(
      "ark: error: sources does not take --ref; it works on the work tree\n",
    );
  });

  it("exits 0 and says where sources go when no log has any", async () => {
    const d = await dualRepo();
    repos.push(d.repo);
    expect(await ark(d.repo, ["sources", "fetch"])).toEqual({
      code: 0,
      stdout: "no [[sources]] in adr.toml or issues.toml\n",
      stderr: "",
    });
    const json = await ark(d.repo, ["sources", "fetch", "--json"]);
    expect(JSON.parse(json.stdout)).toMatchObject({ format: "ark-sources/v1", sources: [] });
  });

  it("is what the kind does when the repository has one kind, skipped sources included", async () => {
    const tracker = await issueSource(["Provide the API"]);
    repos.push(tracker.src, tracker.bare);
    const repo = await cliRepo({
      "docs/adr/adr.toml": sourceEntry("tracker", tracker.url, "issues"),
    });
    repos.push(repo);
    await seedDecision(repo, "Use Postgres");
    const viaArk = await ark(repo, ["sources", "fetch"]);
    const viaAdr = runAdr(repo, ["sources", "fetch"]);
    expect([viaArk.code, viaArk.stdout]).toEqual([viaAdr.status, viaAdr.stdout]);
    expect(viaArk.stdout).toBe("skipped tracker (kind issues isn't read by adr)\n");
    expect((await ark(repo, ["sources", "fetch", "tracker"])).stderr).toBe(
      "ark: error: source tracker has kind issues, which adr doesn't read\n",
    );
    expect(runAdr(repo, ["sources", "fetch", "tracker"]).stderr).toBe(
      "adr: error: source tracker has kind issues, which adr doesn't read\n",
    );
  });

  it("leaves a kind's own sources command as it is", async () => {
    const f = await fixtures();
    expect(runAdr(f.d.repo, ["sources", "fetch"]).stdout).toBe(
      `fetched platform (main) at ${f.platformAt}\n`,
    );
    expect(runIssues(f.d.repo, ["sources", "fetch"]).stdout).toBe(
      `fetched tracker (main) at ${f.trackerAt}\n`,
    );
  });

  it("exits 2 in a repository with no log, naming the commands that start one", async () => {
    const d = await dualRepo();
    repos.push(d.repo);
    await d.repo.git.run(["rm", "-rq", "docs"]);
    await d.repo.commit("chore: drop logs");
    expect((await ark(d.repo, ["sources", "fetch"])).stderr).toBe(
      "ark: error: this repository has no adr or issues log; start one with ark adr init and ark issues init\n",
    );
  });
});
