import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GIT_ENV_ISOLATION } from "@nikovirtala/ledger";
import { createMcpServer, type McpPerson } from "@nikovirtala/ledger/mcp";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ARK_VERSION,
  connect,
  isError,
  runArkCli,
  structured,
  text,
  toolNames,
} from "../test-support/ark-mcp.js";
import { AS_NIKO, type ListFixture, listRepo, NIKO } from "../test-support/list-fixture.js";
import { SHARED_VERBS } from "./index.js";

// `ark_list` mounted in a server of ledger's, as ?148 will mount it in `ark mcp`: the tool is
// built, and the document it returns is the one `ark list --json` prints (ADR-0012). The rows are
// those of the worked example "My open bugs", asked as an agent acting for niko@example.com asks.

let f: ListFixture;
let empty: TempRepo;
const open: (() => Promise<void>)[] = [];
beforeAll(async () => {
  f = await listRepo();
  empty = await createTempRepo({ files: { "README.md": "readme\n" } });
}, 120_000);
afterAll(async () => {
  for (const close of open.splice(0)) await close();
  await f?.repo.dispose();
  await empty?.dispose();
});

/** A client of a server that has only `ark_list`, for a connection that acts for `person`. */
async function serve(repo: TempRepo, person: McpPerson): Promise<Client> {
  const list = SHARED_VERBS.find((v) => v.name === "list");
  if (list === undefined) throw new Error("no list verb");
  const tool = list.mcp.build({
    cwd: repo.root,
    env: { ...repo.env, ...GIT_ENV_ISOLATION },
    version: ARK_VERSION,
  });
  const { server } = await createMcpServer({
    name: "ark",
    version: ARK_VERSION,
    specs: [{ name: "ark", tools: [tool] }],
    person,
    fallbackAgent: null,
    warnings: { write: () => {} },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "list-test", version: "1" });
  await client.connect(clientSide);
  open.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

let niko: Client;
beforeAll(async () => {
  niko = await serve(f.repo, { email: NIKO });
}, 120_000);

const call = (args: Record<string, unknown>, client = niko) =>
  client.callTool({ name: "ark_list", arguments: args });
/** What `ark list … --json` prints, exactly. */
const cliJson = (...args: string[]) => {
  const r = runArkCli(f.repo, ["list", ...args, "--json"], { env: AS_NIKO });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
};
/** The document of a result as the CLI prints it: indented, with a newline. */
const printed = (r: unknown) => `${JSON.stringify(structured(r), null, 2)}\n`;
interface Doc {
  readonly logs: { readonly kind: string; readonly inactive_omitted?: number }[];
  readonly records: { readonly display: string }[];
}
const doc = (r: unknown) => structured(r) as unknown as Doc;
const shown = (r: unknown) => doc(r).records.map((x) => x.display);

describe("ark_list", { timeout: 60_000 }, () => {
  it("is the one tool of the server, read-only, with the inputs of the design", async () => {
    expect(await toolNames(niko)).toEqual(["ark_list"]);
    const tool = (await niko.listTools()).tools[0];
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(tool?.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual([
      "kind",
      "state",
      "include_inactive",
      "label",
      "assignee",
      "limit",
      "source",
    ]);
  });

  it("returns the active records of each kind for {}, and how many each log left out", async () => {
    const r = await call({});
    expect(isError(r)).toBe(false);
    expect(shown(r)).toEqual(["ADR-0002", "?2", "?1"]);
    expect(doc(r).logs.map((l) => [l.kind, l.inactive_omitted])).toEqual([
      ["adr", 1],
      ["issues", 1],
    ]);
  });

  it("returns ?1 for state open, label type:bug and assignee me, as the person the client acts for", async () => {
    const r = await call({ state: ["open"], label: ["type:bug"], assignee: ["me"] });
    expect(shown(r)).toEqual(["?1"]);
    expect(doc(r).logs.map((l) => l.inactive_omitted)).toEqual([undefined, undefined]);
  });

  it("returns every bug for label and include_inactive", async () => {
    const r = await call({ label: ["type:bug"], include_inactive: true });
    expect(shown(r)).toEqual(["?2", "?1", "?3"]);
    expect(doc(r).logs.map((l) => l.inactive_omitted)).toEqual([undefined, undefined]);
  });

  it("refuses a state that neither kind has, naming the states of both", async () => {
    const r = await call({ state: ["done"] });
    expect(isError(r)).toBe(true);
    const message =
      'unknown state "done"; the states are adr: proposed, accepted, rejected, withdrawn, deprecated, superseded; issues: open, in-progress, closed';
    expect(structured(r)).toEqual({ format: "ark-error/v1", error: { code: "usage", message } });
    expect(text(r)).toBe(`usage: ${message}`);
  });

  it("returns the document `ark list --json` prints, byte for byte, in both places a client reads it", async () => {
    for (const [args, cli] of [
      [{}, []],
      [
        { state: ["open"], label: ["type:bug"], assignee: ["me"] },
        ["--state", "open", "--label", "type:bug", "--assignee", "me"],
      ],
      [{ label: ["type:bug"], include_inactive: true }, ["--label", "type:bug", "--all"]],
      [{ kind: "issues", limit: 1 }, ["--kind", "issues", "--limit", "1"]],
      [{ state: ["superseded", "closed"] }, ["--state", "superseded", "--state", "closed"]],
      [{ assignee: ["NIKO@example.com"] }, ["--assignee", "NIKO@example.com"]],
    ] as const) {
      const r = await call(args);
      expect(isError(r), JSON.stringify(args)).toBe(false);
      expect(printed(r), JSON.stringify(args)).toBe(cliJson(...cli));
      const content = (r as { content: { text: string }[] }).content;
      expect(`${content[1]?.text}\n`).toBe(cliJson(...cli));
    }
  });

  it("says in the text what the default left out, and how to include it", async () => {
    const t = text(await call({}));
    expect(t).toMatch(/^ADR-0002 +\S+ +accepted +Use queues\n/);
    expect(t).toMatch(
      /\n\n1 inactive adr omitted, 1 inactive issues omitted \(use include_inactive to include\)\n$/,
    );
    expect(text(await call({ include_inactive: true }))).not.toMatch(/omitted/);
  });

  it("takes `me` from the connection's person, and never from the process environment (ARK-31)", async () => {
    vi.stubEnv("ARK_AGENT", "some-agent");
    vi.stubEnv("ARK_ON_BEHALF_OF", "someone-else@example.com");
    try {
      expect(shown(await call({ assignee: ["me"] }))).toEqual(["?2", "?1"]);
      const other = await serve(f.repo, { email: "someone-else@example.com" });
      expect(shown(await call({ assignee: ["me"] }, other))).toEqual([]);
      // With no person, the agent acts for the git identity, and niko's issues aren't theirs.
      const nobody = await serve(f.repo, { email: null, why: "unset" });
      expect(shown(await call({ assignee: ["me"] }, nobody))).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    [{ state: ["open"], include_inactive: true }, "state can't be combined with include_inactive"],
    [{ kind: "plan" }, 'unknown kind "plan"; the repository has adr, issues'],
    [{ source: "platform" }, "unknown source platform; there are no sources"],
    [
      { kind: "adr", state: ["open"] },
      'unknown state "open"; the states are adr: proposed, accepted, rejected, withdrawn, deprecated, superseded',
    ],
  ])("refuses %j as a usage error", async (args, message) => {
    const r = await call(args);
    expect(isError(r)).toBe(true);
    expect(structured(r)).toMatchObject({ error: { code: "usage", message } });
  });

  it("refuses a repository with no kind, and names the commands that start one", async () => {
    const client = await serve(empty, { email: NIKO });
    const r = await call({}, client);
    expect(isError(r)).toBe(true);
    expect(structured(r)).toMatchObject({
      error: {
        code: "usage",
        message:
          "this repository has no adr or issues log; start one with ark adr init and ark issues init",
      },
    });
  });

  it("refuses an input it doesn't have, or one out of range", async () => {
    for (const args of [
      { since: "main" },
      { root: "docs/adr" },
      { ref: "main" },
      { all: true },
      { limit: 0 },
      { limit: 1001 },
      { limit: 1.5 },
      { state: [] },
      { state: ["open", "open"] },
      { label: [] },
      { assignee: "me" },
      { kind: "" },
      { source: "" },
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
  it("doesn't list ark_list yet: its tools stay the old ones until ?148", async () => {
    const c = await connect(f.repo);
    try {
      const names = await toolNames(c.client);
      expect(names).not.toContain("ark_list");
      expect(names.filter((n) => n.startsWith("ark_"))).toEqual([]);
      expect(names).toContain("adr_list");
      expect(names).toContain("issues_list");
    } finally {
      await c.close();
    }
  });
});
