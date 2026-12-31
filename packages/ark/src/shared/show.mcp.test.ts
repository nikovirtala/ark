import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GIT_ENV_ISOLATION } from "@nikovirtala/ledger";
import { createMcpServer } from "@nikovirtala/ledger/mcp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ARK_VERSION,
  connect,
  isError,
  runArkCli,
  structured,
  text,
  toolNames,
} from "../test-support/ark-mcp.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";
import { SHARED_VERBS } from "./index.js";

// `ark_show` mounted in a server of ledger's, as ?148 will mount it in `ark mcp`: the tool is
// built, and the document it returns is the one `ark show --json` prints (ADR-0012).

let f: ShowFixture;
let client: Client;
let close: () => Promise<void>;
beforeAll(async () => {
  f = await showRepo();
  const show = SHARED_VERBS[0];
  if (show === undefined) throw new Error("no show verb");
  const tool = show.mcp.build({
    cwd: f.repo.root,
    env: { ...f.repo.env, ...GIT_ENV_ISOLATION },
    version: ARK_VERSION,
  });
  const { server } = await createMcpServer({
    name: "ark",
    version: ARK_VERSION,
    specs: [{ name: "ark", tools: [tool] }],
    person: { email: null, why: "unset" },
    fallbackAgent: null,
    warnings: { write: () => {} },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  client = new Client({ name: "show-test", version: "1" });
  await client.connect(clientSide);
  close = async () => {
    await client.close();
    await server.close();
  };
}, 120_000);
afterAll(async () => {
  await close?.();
  await f?.repo.dispose();
});

const call = (args: Record<string, unknown>) =>
  client.callTool({ name: "ark_show", arguments: args });
/** What `ark show … --json` prints, exactly. */
const cliJson = (...args: string[]) => {
  const r = runArkCli(f.repo, ["show", ...args, "--json"]);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
};
/** The document of a result as the CLI prints it: indented, with a newline. */
const printed = (r: unknown) => `${JSON.stringify(structured(r), null, 2)}\n`;

describe("ark_show", { timeout: 60_000 }, () => {
  it("is the one tool of the server, read-only, with the inputs of the design", async () => {
    expect(await toolNames(client)).toEqual(["ark_show"]);
    const tool = (await client.listTools()).tools[0];
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(tool?.inputSchema).toMatchObject({
      type: "object",
      required: ["id"],
      additionalProperties: false,
    });
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual([
      "id",
      "kind",
      "ref",
      "include_history",
      "include_comments",
    ]);
  });

  it("returns the document `ark show --json` prints, byte for byte, in both places a client reads it", async () => {
    for (const [args, cli] of [
      [{ id: f.decision.base }, [f.decision.base]],
      [{ id: "ADR-1" }, ["ADR-1"]],
      [{ id: "?2" }, ["?2"]],
      [{ id: "5" }, ["5"]],
      [{ id: "1", kind: "adr" }, ["1", "--kind", "adr"]],
      [{ id: f.issue.second, include_history: true }, [f.issue.second, "--history"]],
      [{ id: f.issue.second, include_comments: false }, [f.issue.second, "--no-comments"]],
      [{ id: f.issue.second, include_comments: true }, [f.issue.second, "--comments"]],
      [{ id: f.decision.base, ref: f.before }, [f.decision.base, "--ref", f.before]],
    ] as const) {
      const r = await call(args);
      expect(isError(r), JSON.stringify(args)).toBe(false);
      expect(printed(r), JSON.stringify(args)).toBe(cliJson(...cli));
      const content = (r as { content: { text: string }[] }).content;
      expect(`${content[1]?.text}\n`).toBe(cliJson(...cli));
    }
  });

  it("returns the record, its links from both sides, and the kind's document under data", async () => {
    const doc = structured(await call({ id: "ADR-1" })) as {
      format: string;
      records: {
        kind: string;
        links: { relation: string; id: string }[];
        data: { format: string };
      }[];
    };
    expect(doc.format).toBe("ark-record/v1");
    expect(doc.records[0]?.kind).toBe("adr");
    expect(doc.records[0]?.data.format).toBe("adr-show/v1");
    expect(doc.records[0]?.links.map((l) => [l.relation, l.id])).toEqual([
      ["implements", f.issue.impl],
      ["implements", f.issue.second],
    ]);
  });

  it("defaults include_history to false and include_comments to true", async () => {
    const data = (
      structured(await call({ id: f.issue.second })) as {
        records: { data: Record<string, unknown> }[];
      }
    ).records[0]?.data;
    expect(data?.events).toBeNull();
    expect(data?.comments).toHaveLength(1);
    const off = (
      structured(await call({ id: f.issue.second, include_comments: false })) as {
        records: { data: Record<string, unknown> }[];
      }
    ).records[0]?.data;
    expect(off?.comments).toBeNull();
    const on = (
      structured(await call({ id: f.issue.second, include_history: true })) as {
        records: { data: Record<string, unknown> }[];
      }
    ).records[0]?.data;
    expect(Array.isArray(on?.events)).toBe(true);
  });

  it("reads the logs as of `ref`", async () => {
    const doc = structured(await call({ id: "ADR-1", ref: f.before })) as {
      logs: { ref: string }[];
      records: { links: unknown[] }[];
    };
    expect(doc.records[0]?.links).toEqual([]);
    expect(doc.logs[0]?.ref).toBe(f.before);
  });

  // The header leads the text, so an agent reads SUPERSEDED or DUPLICATE before anything else.
  it.each([
    ["SUPERSEDED", () => f.decision.old, "ADR-0002", "superseded", "SUPERSEDED by ADR-0003 "],
    ["DEPRECATED", () => f.decision.deprecated, "ADR-0004", "deprecated", "DEPRECATED on "],
    ["DUPLICATE", () => f.issue.dup, "?6", "closed", "DUPLICATE of ?5 (open)."],
    ["BLOCKED", () => f.issue.blocked, "?4", "open", "BLOCKED by ?3 (open)."],
    ["CLOSED", () => f.issue.done, "?7", "closed", "CLOSED on "],
  ])("leads the text with the %s header", async (_word, id, display, state, warning) => {
    const [first, second] = text(await call({ id: id() })).split("\n");
    expect(first).toBe(`${display} (${id()}) · ${state}`);
    expect(second?.startsWith(warning)).toBe(true);
  });

  it("follows the kind's own text with the links, and repeats no header", async () => {
    const t = text(await call({ id: "ADR-1" }));
    expect(t.split("\n")[0]).toBe(`ADR-0001 (${f.decision.base}) · accepted`);
    expect(t.split("\n").filter((l) => l.startsWith("ADR-0001 ("))).toHaveLength(1);
    expect(t).toContain("Title:      Use Postgres");
    expect(t).toMatch(
      /\nLinks:\n {2}implemented by {2}\?1 Install Postgres \(open\)\n {2}implemented by {2}\?2 /,
    );
  });

  it("refuses a bare number that two kinds have, and lists both", async () => {
    const r = await call({ id: "1" });
    expect(isError(r)).toBe(true);
    const message =
      "1 matches ADR-0001 and ?1; run ark adr show 1 or ark issues show 1, or write ADR-1 or '?1'";
    expect(structured(r)).toEqual({
      format: "ark-error/v1",
      error: { code: "usage", message },
    });
    expect(text(r)).toBe(`usage: ${message}`);
  });

  it.each([
    [{ id: "zzzzzzzz" }, "unknown ref zzzzzzzz: no record has that id, number or name"],
    [{ id: "1", kind: "plan" }, "unknown kind plan; this repository has adr and issues"],
    [{ id: "12", kind: "adr" }, "unknown ref 12: no record in adr has that id, number or name"],
    [
      { id: "x:y" },
      "x:y is in another log; cross-log references aren't supported yet in a shared verb",
    ],
  ])("refuses %j as a usage error", async (args, message) => {
    const r = await call(args);
    expect(isError(r)).toBe(true);
    expect(structured(r)).toMatchObject({ error: { code: "usage", message } });
  });

  it("refuses an input it doesn't have, such as root or commits, and a missing id", async () => {
    for (const args of [
      { id: "ADR-1", root: "docs/adr" },
      { id: "ADR-1", include_commits: true },
      {},
    ]) {
      const r = await call(args).then(
        (x) => x,
        (e: unknown) => e,
      );
      const failed = r instanceof Error || isError(r);
      expect(failed, JSON.stringify(args)).toBe(true);
    }
  });

  it("refuses an id or ref that is empty or too long", async () => {
    for (const args of [
      { id: "" },
      { id: "x".repeat(65) },
      { id: "ADR-1", ref: "" },
      { id: "ADR-1", kind: "" },
    ]) {
      const r = await call(args).then(
        (x) => x,
        (e: unknown) => e,
      );
      expect(r instanceof Error || isError(r), JSON.stringify(args)).toBe(true);
    }
  });
});

describe("ark mcp", { timeout: 60_000 }, () => {
  it("doesn't list ark_show yet: its tools stay the old ones until ?148", async () => {
    const c = await connect(f.repo);
    try {
      const names = await toolNames(c.client);
      expect(names).not.toContain("ark_show");
      expect(names.filter((n) => n.startsWith("ark_"))).toEqual([]);
      expect(names).toContain("adr_get");
      expect(names).toContain("issues_get");
    } finally {
      await c.close();
    }
  });
});
