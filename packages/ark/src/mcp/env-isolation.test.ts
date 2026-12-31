import { readdirSync, readFileSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GIT_ENV_ISOLATION } from "@nikovirtala/ledger";
import { createMcpHandler } from "@nikovirtala/ledger/mcp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Fixture, suiteRepo } from "../test-support/ark-fixture.js";
import { ARK_VERSION, copyRepo, type Repo, structured } from "../test-support/ark-mcp.js";
import { createArkMcpServer } from "./server.js";

// ARK-31: the server is built per connection from a repository, a person and a fallback agent name
// that its caller gives. It reads none of them from the process environment, so a server mounted in
// a process whose ARK_AGENT and ARK_ON_BEHALF_OF say something else records what it was given.
const MOUNTED = { email: "mounted@example.com" };

describe("a server mounted with a person and an agent name", { timeout: 120_000 }, () => {
  let fx: Fixture;
  beforeAll(async () => {
    fx = await suiteRepo();
  }, 120_000);
  afterAll(async () => {
    await fx?.repo.dispose();
  });
  beforeEach(() => {
    vi.stubEnv("ARK_AGENT", "wrong-agent");
    vi.stubEnv("ARK_ON_BEHALF_OF", "wrong@example.com");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const gitEnv = (repo: Repo): NodeJS.ProcessEnv => ({ ...repo.env, ...GIT_ENV_ISOLATION });

  /** What a host does: one server per request, from the person and the name it has for the connection. */
  async function overHttp(
    repo: Repo,
    who: { email: string },
    fallbackAgent: string,
    clientName: string,
  ) {
    const handler = createMcpHandler(
      async () =>
        (
          await createArkMcpServer({
            cwd: repo.root,
            version: ARK_VERSION,
            person: who,
            fallbackAgent,
            gitEnv: gitEnv(repo),
            warnings: { write: () => {} },
            versionCheck: false,
          })
        ).server,
    );
    const client = new Client({ name: clientName, version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://mcp.invalid/mcp"), {
        fetch: (input, init) => handler.fetch(new Request(input, init)),
      }),
    );
    return {
      client,
      async close() {
        await client.close();
        await handler.close();
      },
    };
  }

  /** The same server for one connection in memory, where the client's name is known. */
  async function inMemory(
    repo: Repo,
    who: { email: string },
    fallbackAgent: string,
    clientName: string,
  ) {
    const handle = await createArkMcpServer({
      cwd: repo.root,
      version: ARK_VERSION,
      person: who,
      fallbackAgent,
      gitEnv: gitEnv(repo),
      warnings: { write: () => {} },
      versionCheck: false,
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await handle.server.connect(serverSide);
    const client = new Client({ name: clientName, version: "1" });
    await client.connect(clientSide);
    return {
      client,
      async close() {
        await client.close();
        await handle.idle();
        await handle.server.close();
      },
    };
  }

  /** The text of the event file a write made. */
  async function eventOf(repo: Repo, result: unknown): Promise<string> {
    const written = (structured(result).written as string[]).find((w) => w.includes("/events/"));
    if (written === undefined)
      throw new Error(`no event written: ${JSON.stringify(structured(result))}`);
    return readFile(join(repo.root, written), "utf8");
  }

  /**
   * One write of each kind, one after the other: over HTTP each request builds a server with a queue
   * of its own, so two calls at once would commit at once in the same repository.
   */
  const writes = async (client: Client) => [
    await client.callTool({
      name: "adr_note",
      arguments: { id: fx.decision.base, text: "A note." },
    }),
    await client.callTool({
      name: "issues_comment",
      arguments: { id: fx.issue.open, text: "A comment." },
    }),
  ];

  it("sees the conflicting values in the process, so the test means something", () => {
    expect(process.env.ARK_AGENT).toBe("wrong-agent");
    expect(process.env.ARK_ON_BEHALF_OF).toBe("wrong@example.com");
  });

  it.each([
    ["a client with a name, in memory", inMemory, "normal-client", "normal-client"],
    ["a client with no usable name, in memory", inMemory, "!!!", "mounted-agent"],
    [
      "a client with a name, over HTTP (a server per request sees no name)",
      overHttp,
      "normal-client",
      "mounted-agent",
    ],
    ["a client with no usable name, over HTTP", overHttp, "!!!", "mounted-agent"],
  ] as const)(
    "records the mounted person and agent for adr_note and issues_comment from %s",
    async (_label, mount, clientName, agent) => {
      const repo = await copyRepo(fx.repo);
      const c = await mount(repo, MOUNTED, "mounted-agent", clientName);
      try {
        for (const result of await writes(c.client)) {
          expect(structured(result).ok).toBe(true);
          const event = await eventOf(repo, result);
          expect(event).toContain(`on_behalf_of: ${MOUNTED.email}`);
          expect(event).toMatch(new RegExp(`agent: ${agent}\\b`));
          expect(event).not.toContain("wrong@example.com");
          expect(event).not.toContain("wrong-agent");
        }
      } finally {
        await c.close();
        await repo.dispose();
      }
    },
  );

  it("gives git and its hooks neither variable of the process", async () => {
    const repo = await copyRepo(fx.repo);
    try {
      const seen = join(repo.root, "..", "hook-env.txt");
      const hook = join(repo.root, ".git", "hooks", "post-commit");
      await mkdir(join(repo.root, ".git", "hooks"), { recursive: true });
      await writeFile(hook, `#!/bin/sh\nenv | grep '^ARK_' >> '${seen}'\necho ran >> '${seen}'\n`);
      await chmod(hook, 0o755);
      const c = await inMemory(repo, MOUNTED, "mounted-agent", "normal-client");
      try {
        const [result] = await writes(c.client);
        expect(structured(result).ok).toBe(true);
      } finally {
        await c.close();
      }
      // The hook ran, and saw no ARK_ variable.
      expect(await readFile(seen, "utf8")).toBe("ran\nran\n");
    } finally {
      await repo.dispose();
    }
  });

  it("records each person for two servers mounted at once in one process", async () => {
    const [a, b] = [await copyRepo(fx.repo), await copyRepo(fx.repo)];
    const people = [
      { repo: a, who: { email: "ann@example.com" }, agent: "ann-agent" },
      { repo: b, who: { email: "bob@example.com" }, agent: "bob-agent" },
    ];
    const mounted = await Promise.all(people.map((p) => overHttp(p.repo, p.who, p.agent, "!!!")));
    try {
      // The two servers write at once, each its own two writes in turn.
      const results = (
        await Promise.all(
          mounted.map(async (c, i) => (await writes(c.client)).map((result) => ({ i, result }))),
        )
      ).flat();
      expect(results).toHaveLength(4);
      for (const { i, result } of results) {
        const p = people[i];
        if (p === undefined) throw new Error("no such person");
        const event = await eventOf(p.repo, result);
        expect(event).toContain(`on_behalf_of: ${p.who.email}`);
        expect(event).toMatch(new RegExp(`agent: ${p.agent}\\b`));
        const other = people[1 - i];
        expect(event).not.toContain(other?.who.email ?? "?");
        expect(event).not.toContain("wrong");
      }
    } finally {
      for (const c of mounted) await c.close();
      await a.dispose();
      await b.dispose();
    }
  });

  it("records two people on one repository, one after the other, each as itself", async () => {
    const repo = await copyRepo(fx.repo);
    try {
      for (const [email, agent] of [
        ["ann@example.com", "ann-agent"],
        ["bob@example.com", "bob-agent"],
      ] as const) {
        const c = await overHttp(repo, { email }, agent, "!!!");
        try {
          const [result] = await writes(c.client);
          const event = await eventOf(repo, result);
          expect(event).toContain(`on_behalf_of: ${email}`);
          expect(event).toMatch(new RegExp(`agent: ${agent}\\b`));
        } finally {
          await c.close();
        }
      }
    } finally {
      await repo.dispose();
    }
  });

  it("refuses a person that isn't an email address when the server is built", async () => {
    const repo = await copyRepo(fx.repo);
    try {
      await expect(
        createArkMcpServer({
          cwd: repo.root,
          version: ARK_VERSION,
          person: { email: "mounted" },
          fallbackAgent: null,
          gitEnv: gitEnv(repo),
        }),
      ).rejects.toThrow(/not an email address/);
    } finally {
      await repo.dispose();
    }
  });
});

describe("the code of ark mcp", () => {
  const dir = new URL(".", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  /** The code of a file, without its comments. */
  const code = (url: URL) =>
    readFileSync(url, "utf8")
      .split("\n")
      .filter((l) => !/^\s*(\*|\/[/*])/.test(l))
      .join("\n");

  it("never reads the process environment", () => {
    expect(files).toContain("server.ts");
    for (const f of files) expect(code(new URL(f, dir)), f).not.toMatch(/process\.env/);
  });

  it("names ARK_AGENT and ARK_ON_BEHALF_OF in no file of the server but server.ts", () => {
    for (const f of files.filter((f) => f !== "server.ts")) {
      expect(code(new URL(f, dir)), f).not.toMatch(/ARK_AGENT|ARK_ON_BEHALF_OF/);
    }
    expect(code(new URL("server.ts", dir))).toMatch(/ARK_ON_BEHALF_OF/);
  });
});
