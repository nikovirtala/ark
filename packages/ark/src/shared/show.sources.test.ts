import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { cliRepo, runAdr, seedDecision } from "../kinds/adr/test-support/cli.js";
import {
  type DecisionSourceFixture,
  decisionSource,
  sourceToml,
} from "../kinds/adr/test-support/sources.js";
import { seedIssue } from "../kinds/issues/test-support/cli.js";
import { runArkCli } from "../test-support/ark-mcp.js";

// A decision links to a decision in another repository, named in adr.toml's [[sources]]. `ark show`
// follows that link through the cached source, whichever kinds the repository has.

const disposables: TempRepo[] = [];
afterEach(async () => {
  for (const r of disposables.splice(0)) await r.dispose();
});

async function consumer(o: { readonly withIssues: boolean; readonly fetch: boolean }) {
  const s: DecisionSourceFixture = await decisionSource(["Use Aurora"]);
  disposables.push(s.src, s.bare);
  const r = await cliRepo({ "docs/adr/adr.toml": sourceToml("platform", s.url) });
  disposables.push(r);
  const a = await seedDecision(r, "Use the platform's queue");
  const target = s.ids[0] ?? "";
  expect(runAdr(r, ["link", a, `platform:${target}`, "--commit"]).status).toBe(0);
  if (o.fetch) expect(runAdr(r, ["sources", "fetch"]).status).toBe(0);
  if (o.withIssues) await seedIssue(r, "Use the queue");
  return { r, a, target };
}

const linksOf = (r: TempRepo, id: string) => {
  const out = runArkCli(r, ["show", id, "--json"]);
  expect(out.status, out.stderr).toBe(0);
  return (JSON.parse(out.stdout) as { records: { links: Record<string, unknown>[] }[] }).records[0]
    ?.links;
};

describe("ark show of a link into a cached adr.toml source", { timeout: 120_000 }, () => {
  it.each([
    ["in a repository with both kinds", true],
    ["in a repository with decisions only", false],
  ])("resolves it as found %s", async (_name, withIssues) => {
    const { r, a, target } = await consumer({ withIssues, fetch: true });
    expect(linksOf(r, a)).toEqual([
      {
        direction: "forward",
        relation: "relates-to",
        keeps: {},
        status: "found",
        kind: "adr",
        source: "platform",
        id: target,
        display: expect.any(String),
        title: "Use Aurora",
        state: "accepted",
        resolution: null,
      },
    ]);
    expect(runArkCli(r, ["show", a]).stdout).toMatch(
      /^ {2}relates-to {2}\S+ Use Aurora \(accepted\)$/m,
    );
  });

  it("reads a source that isn't cached as unread, never going to the network", async () => {
    const { r, a, target } = await consumer({ withIssues: true, fetch: false });
    expect(linksOf(r, a)).toEqual([
      expect.objectContaining({ status: "unread", kind: "adr", source: "platform", id: target }),
    ]);
  });
});
