import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ADR_CONFIG,
  adrToml,
  copyRepo,
  ISSUES_CONFIG,
  isError,
  issuesToml,
  structured,
  text,
} from "../test-support/ark-mcp.js";
import {
  allKinds,
  commitConfig,
  commitCount,
  eventsOf,
  linkClient,
  porcelain,
} from "../test-support/link-fixture.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark_link`, as ?148 will mount it in `ark mcp`: built here beside `ark_show` in a server of
// ledger's. It checks the relation, then writes through the starting kind, as its agent, under its
// policy (ARK-7, ARK-13, ARK-31, ARK-58). The second worked example of the design is the first test.

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

const PERSON = { email: "nikovirtala@users.noreply.github.com" };

/** Runs `then` with a copy of the fixture, a client on a server with the shared link tools, and that client's `call`. */
async function withServer<T>(
  then: (s: {
    call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    repo: Awaited<ReturnType<typeof copyRepo>>;
  }) => Promise<T>,
  o: {
    readonly clientName?: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly files?: Record<string, string>;
  } = {},
): Promise<T> {
  const repo = await copyRepo(f.repo);
  if (o.files !== undefined) commitConfig(repo, o.files);
  const c = await linkClient(repo, {
    kinds: await allKinds(),
    person: PERSON,
    ...(o.clientName === undefined ? {} : { clientName: o.clientName }),
    ...(o.env === undefined ? {} : { env: o.env }),
  });
  try {
    return await then({
      repo,
      call: (name, args) => c.client.callTool({ name, arguments: args }),
    });
  } finally {
    await c.close();
    await repo.dispose();
  }
}

describe("ark_link: the second worked example", { timeout: 60_000 }, () => {
  it("writes one linked event under the issue, and the decision lists it derived", async () => {
    await withServer(async ({ call, repo }) => {
      const before = porcelain(repo);
      const r = await call("ark_link", { id: "?3", to: "ADR-1", rel: "implements" });
      expect(isError(r), text(r)).toBe(false);
      expect(structured(r)).toMatchObject({ format: "issues-write/v1", command: "link", ok: true });
      expect(text(r)).toMatch(/Linked \?3 \(\w+\) implements ADR-1\n/);
      const mine = eventsOf(repo, "docs/issues/events", "linked").filter(
        (e) => e.subject === f.issue.blocker,
      );
      expect(mine).toHaveLength(1);
      expect(mine[0]?.data).toMatchObject({ rel: "implements", to: `adr:${f.decision.base}` });
      const added = porcelain(repo).filter((l) => !before.includes(l));
      expect(added).toHaveLength(1);
      expect(added.some((l) => l.includes("docs/adr"))).toBe(false);

      const shown = await call("ark_show", { id: "ADR-1" });
      expect(text(shown)).toMatch(/implemented by +\?3 Provision the host/);
    });
  });

  it("is a write tool with the inputs of the design, and a bare number the relation narrows", async () => {
    await withServer(async ({ call, repo }) => {
      const r = await call("ark_link", { id: "?3", to: "1", rel: "implements" });
      expect(isError(r), text(r)).toBe(false);
      const mine = eventsOf(repo, "docs/issues/events", "linked").find(
        (e) => e.subject === f.issue.blocker,
      );
      expect(mine?.data).toMatchObject({ to: `adr:${f.decision.base}` });
      const second = await call("ark_link", { id: "?4", to: "1", rel: "depends-on" });
      expect(isError(second), text(second)).toBe(false);
    });
  });

  it("lists the inputs and the write annotations", async () => {
    const repo = await copyRepo(f.repo);
    const c = await linkClient(repo, { kinds: await allKinds() });
    try {
      const tools = (await c.client.listTools()).tools.filter((t) => t.name.startsWith("ark_l"));
      expect(tools.map((t) => t.name)).toEqual(["ark_link"]);
      expect(tools[0]?.inputSchema).toMatchObject({
        required: ["id", "to"],
        additionalProperties: false,
        properties: {
          id: { type: "string", minLength: 1, maxLength: 64 },
          to: { type: "string", minLength: 1, maxLength: 100 },
          rel: { type: "string", minLength: 1, maxLength: 64 },
        },
      });
      expect(tools[0]?.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      });
    } finally {
      await c.close();
      await repo.dispose();
    }
  });
});

describe("ark_link: what the starting kind declares (ARK-13)", { timeout: 60_000 }, () => {
  it.each([
    [
      { id: "?3", to: "?1", rel: "refines" },
      "issues doesn't declare refines; a link from issues can write part-of, depends-on, relates-to and implements",
    ],
    [
      { id: "ADR-1", to: "ADR-2", rel: "implements" },
      "adr doesn't declare implements; a link from adr can write relates-to, refines and depends-on",
    ],
    [
      { id: "ADR-1", to: "?1" },
      "relates-to from adr points at adr, and '?1' is in issues; adr declares no relation toward issues",
    ],
    [
      { id: "?3", to: "ADR-1", rel: "depends-on" },
      "depends-on from issues points at issues, and ADR-0001 is in adr; from issues to adr you can write implements",
    ],
    [
      { id: "1", to: "?2" },
      "1 matches ADR-0001 and ?1; run ark adr link 1 or ark issues link 1, or write ADR-1 or '?1'",
    ],
  ])("refuses %j and writes nothing", async (args, message) => {
    await withServer(async ({ call, repo }) => {
      const before = porcelain(repo);
      const r = await call("ark_link", args);
      expect(isError(r)).toBe(true);
      expect(text(r)).toBe(`usage: ${message}`);
      expect(porcelain(repo)).toEqual(before);
    });
  });

  it.each([
    ["plan:abcd1234", "part-of"],
    ["plan:abcd1234/w7ax", "part-of"],
    ["plan:session-views", "part-of"],
    ["plan:abcd1234", "relates-to"],
    ["plan:abcd1234/w7ax", "relates-to"],
    ["plan:session-views", "relates-to"],
    ["plan:session-views", "depends-on"],
    ["plan:session-views", "implements"],
  ])("refuses %s under %s (ARK-58) and writes nothing", async (to, rel) => {
    await withServer(async ({ call, repo }) => {
      const before = porcelain(repo);
      const r = await call("ark_link", { id: "?3", to, rel });
      expect(isError(r)).toBe(true);
      expect(text(r)).toBe(
        `usage: ${to} is a plan; this version reads links to plans but does not write them yet`,
      );
      expect(porcelain(repo)).toEqual(before);
    });
  });

  it("refuses a target with a part", async () => {
    await withServer(async ({ call }) => {
      const r = await call("ark_link", { id: "?3", to: "adr:ADR-1/2", rel: "implements" });
      expect(isError(r)).toBe(true);
      expect(text(r)).toMatch(/names a part of a record; no relation keeps a part yet/);
    });
  });
});

describe("ark_link: attribution and policy", { timeout: 60_000 }, () => {
  it("records the MCP client as the agent, acting for the person, and reads no environment", async () => {
    await withServer(
      async ({ call, repo }) => {
        const r = await call("ark_link", { id: "?3", to: "ADR-1", rel: "implements" });
        expect(isError(r), text(r)).toBe(false);
        const e = eventsOf(repo, "docs/issues/events", "linked").find(
          (x) => x.subject === f.issue.blocker,
        );
        expect(e?.actor).toMatchObject({
          kind: "agent",
          agent: "kiro-cli",
          on_behalf_of: "nikovirtala@users.noreply.github.com",
        });
        const d = await call("ark_link", { id: "ADR-1", to: "ADR-2", rel: "refines" });
        expect(isError(d), text(d)).toBe(false);
        expect(eventsOf(repo, "docs/adr", "linked")[0]?.actor).toMatchObject({
          kind: "agent",
          agent: "kiro-cli",
          on_behalf_of: "nikovirtala@users.noreply.github.com",
        });
      },
      {
        clientName: "kiro-cli",
        // What `ark` itself would read; a tool must not (ARK-31).
        env: { ARK_AGENT: "leaked", ARK_ON_BEHALF_OF: "leaked@example.com" },
      },
    );
  });

  it("stages the write when [policy] auto_commit is off, and commits it when it is on", async () => {
    await withServer(async ({ call, repo }) => {
      const n = commitCount(repo);
      const r = await call("ark_link", { id: "?3", to: "ADR-1", rel: "implements" });
      expect(structured(r)).toMatchObject({ ok: true, commit: null });
      expect(commitCount(repo)).toBe(n);
    });
    await withServer(
      async ({ call, repo }) => {
        const n = commitCount(repo);
        const r = await call("ark_link", { id: "?3", to: "ADR-1", rel: "implements" });
        expect(structured(r)).toMatchObject({ ok: true, commit: expect.any(String) });
        expect(commitCount(repo)).toBe(n + 1);
        const d = await call("ark_link", { id: "ADR-1", to: "ADR-2", rel: "refines" });
        expect(structured(d)).toMatchObject({
          format: "adr-write/v1",
          ok: true,
          commit: expect.any(String),
        });
        expect(commitCount(repo)).toBe(n + 2);
      },
      { files: { [ISSUES_CONFIG]: issuesToml({}), [ADR_CONFIG]: adrToml({}) } },
    );
  });

  it("returns the decision's own write document for a link from a decision", async () => {
    await withServer(async ({ call, repo }) => {
      const r = await call("ark_link", { id: "ADR-1", to: "adr:ADR-2", rel: "depends-on" });
      expect(isError(r), text(r)).toBe(false);
      expect(structured(r)).toMatchObject({ format: "adr-write/v1", command: "link", ok: true });
      expect(eventsOf(repo, "docs/adr", "linked")[0]?.data).toMatchObject({
        rel: "depends-on",
        to: f.decision.old,
      });
    });
  });
});
