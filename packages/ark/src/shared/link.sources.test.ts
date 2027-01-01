import type { TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { cliRepo, runAdr, seedDecision } from "../kinds/adr/test-support/cli.js";
import {
  type DecisionSourceFixture,
  decisionSource,
  sourceToml,
} from "../kinds/adr/test-support/sources.js";
import { seedIssue } from "../kinds/issues/test-support/cli.js";
import { sourceToml as issuesSourceToml } from "../kinds/issues/test-support/sources.js";
import {
  connect,
  isError,
  runArkCli,
  structured,
  text,
  toolNames,
} from "../test-support/ark-mcp.js";
import { allKinds, linkClient } from "../test-support/link-fixture.js";

// A link into another repository's log, named in `[[sources]]`: the starting kind's writer checks
// the source, the cached ids and the notes, as `adr link` and `issues link` do (ARK-7). The shared
// verb only refuses a source that holds a kind the relation doesn't point at (ARK-13).

const disposables: TempRepo[] = [];
afterEach(async () => {
  for (const r of disposables.splice(0)) await r.dispose();
});

async function consumer(o: { readonly withIssues: boolean }) {
  const s: DecisionSourceFixture = await decisionSource(["Use Aurora"]);
  disposables.push(s.src, s.bare);
  const r = await cliRepo({ "docs/adr/adr.toml": sourceToml("platform", s.url) });
  disposables.push(r);
  const a = await seedDecision(r, "Use the platform's queue");
  expect(runAdr(r, ["sources", "fetch"]).status).toBe(0);
  if (o.withIssues) await seedIssue(r, "Use the queue");
  return { r, a, target: s.ids[0] ?? "" };
}

describe("ark link and ark_link into a source", { timeout: 120_000 }, () => {
  it.each([
    ["with decisions only", false],
    ["with both kinds", true],
  ])("writes a decision's link to a cached source %s, as adr link does", async (_n, withIssues) => {
    const { r, a, target } = await consumer({ withIssues });
    const shared = runArkCli(r, ["link", a, `platform:${target}`, "--rel", "refines", "--json"]);
    expect(shared.status, shared.stderr).toBe(0);
    expect(JSON.parse(shared.stdout)).toMatchObject({
      format: "adr-write/v1",
      command: "link",
      ok: true,
      notes: [],
    });
    // The same link through the kind's own command is already there.
    const own = runAdr(r, ["link", a, `platform:${target}`, "--rel", "refines", "--json"]);
    expect(JSON.parse(own.stdout)).toMatchObject({ ok: true, written: [] });
  });

  it("writes it through ark_link too", async () => {
    const { r, a, target } = await consumer({ withIssues: true });
    const c = await linkClient(r, { kinds: await allKinds(), clientName: "kiro-cli" });
    try {
      const res = await c.client.callTool({
        name: "ark_link",
        arguments: { id: a, to: `platform:${target}`, rel: "depends-on" },
      });
      expect(isError(res), text(res)).toBe(false);
      expect(structured(res)).toMatchObject({ format: "adr-write/v1", ok: true });
    } finally {
      await c.close();
    }
  });

  it("leaves an unknown source to the kind's writer", async () => {
    const { r, a } = await consumer({ withIssues: false });
    const out = runArkCli(r, ["link", a, "nowhere:abcd1234"]);
    expect(out.status).toBe(2);
    expect(out.stderr).toMatch(/unknown source nowhere/);
  });

  it("refuses a source that holds a kind the relation doesn't point at (ARK-13)", async () => {
    const s = await decisionSource(["Use Aurora"]);
    disposables.push(s.src, s.bare);
    const r = await cliRepo({ "docs/issues/issues.toml": issuesSourceToml("other", s.url) });
    disposables.push(r);
    const id = await seedIssue(r, "Use the queue");
    const out = runArkCli(r, ["link", id, "other:abcd1234", "--rel", "implements"]);
    expect(out.status).toBe(2);
    expect(out.stderr).toBe(
      "ark: error: implements from issues points at adr, and source other holds issues; from issues to issues you can write part-of, depends-on and relates-to\n",
    );
  });
});

describe("ark mcp until ?148", { timeout: 120_000 }, () => {
  it("doesn't list ark_link or ark_unlink", async () => {
    const { r } = await consumer({ withIssues: true });
    const c = await connect(r);
    try {
      const names = await toolNames(c.client);
      expect(names).not.toContain("ark_link");
      expect(names).not.toContain("ark_unlink");
      expect(names).toContain("adr_link");
      expect(names).toContain("issues_unlink");
    } finally {
      await c.close();
    }
  });
});
