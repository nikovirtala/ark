import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedIssue } from "../kinds/issues/test-support/cli.js";
import {
  type Answer,
  closedPort,
  type MockRegistry,
  startRegistry,
  tags,
} from "../test-support/mock-registry.js";
import { type ArkMcpServerHandle, createArkMcpServer, serveArkMcp } from "./server.js";
import { behindNotice } from "./version-check.js";

// ARK-43, the server's half: the line a tool's answer ends with when the server is behind `latest`,
// in the readable text and nowhere else (ADR-0012), and the first call that never waits for it.

const ISSUES = "docs/issues/issues.toml";
const CONFIG = "[policy]\nauto_commit = true\n";
const RUNNING = "0.12.0";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function repoWith(files: Record<string, string> = {}): Promise<TempRepo> {
  const r = await createTempRepo({ files: { "README.md": "x\n", [ISSUES]: CONFIG, ...files } });
  cleanups.push(() => r.dispose());
  await seedIssue(r, "Login fails");
  return r;
}

async function registry(answer: Answer): Promise<MockRegistry> {
  const r = await startRegistry(answer);
  cleanups.push(() => r.close());
  return r;
}

type VersionCheck = NonNullable<Parameters<typeof createArkMcpServer>[0]["versionCheck"]>;

/** A server of `repo` over memory, with the check as given, and a client connected to it. */
async function serve(repo: TempRepo, versionCheck: VersionCheck, version = RUNNING) {
  const warnings: string[] = [];
  const handle = await createArkMcpServer({
    cwd: repo.root,
    version,
    person: { email: "alice@example.com" },
    fallbackAgent: null,
    gitEnv: repo.env,
    warnings: { write: (s) => void warnings.push(s) },
    versionCheck,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await handle.server.connect(serverSide);
  const client = new Client({ name: "mcp-test", version: "1" });
  await client.connect(clientSide);
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await client.close();
    await handle.idle();
  };
  cleanups.push(close);
  return { client, handle, close, warnings };
}

/** What one `issues_list` call answered: the readable text, the JSON text and the document. */
async function listed(client: Client) {
  const r = (await client.callTool({ name: "issues_list", arguments: {} })) as {
    content: { type: string; text: string }[];
    structuredContent: unknown;
    isError?: boolean;
  };
  expect(r.isError).not.toBe(true);
  return {
    readable: r.content[0]?.text ?? "",
    json: r.content[1]?.text ?? "",
    count: r.content.length,
    document: JSON.stringify(r.structuredContent),
  };
}

/** The same call with no check: what every answer is without a notice. */
async function baselineOf(repo: TempRepo) {
  const s = await serve(repo, false);
  const answer = await listed(s.client);
  await s.close();
  return answer;
}

describe("a server that is behind latest", () => {
  it("ends the readable text with the notice, and leaves the document as it is", async () => {
    const repo = await repoWith();
    const baseline = await baselineOf(repo);
    const reg = await registry(tags("0.13.0"));
    const s = await serve(repo, { registryUrl: reg.url });
    await s.handle.versionCheckSettled();

    const answer = await listed(s.client);
    const note = behindNotice({ running: "0.12.0", latest: "0.13.0", pinned: false });
    expect(note).toBe(
      "Note: @nikovirtala/ark 0.12.0 is behind latest (0.13.0); restart the MCP server to update.",
    );
    expect(answer.readable).toBe(`${baseline.readable}\n\n${note}`);
    expect(answer.readable).toContain("0.12.0");
    expect(answer.readable).toContain("0.13.0");
    // The JSON text and `structuredContent` are the CLI's document, byte for byte.
    expect(answer.count).toBe(2);
    expect(answer.json).toBe(baseline.json);
    expect(answer.document).toBe(baseline.document);
    expect(answer.json).not.toContain("Note:");
    expect(answer.document).not.toContain("0.13.0");
    expect(s.warnings).toEqual([]);
  });

  it("puts the notice on every tool's answer that has text, not on errors or documents", async () => {
    const repo = await repoWith();
    const reg = await registry(tags("0.13.0"));
    const s = await serve(repo, { registryUrl: reg.url });
    await s.handle.versionCheckSettled();
    const first = await listed(s.client);
    const second = await listed(s.client);
    expect(first.readable.match(/Note:/g)).toHaveLength(1);
    expect(second.readable).toBe(first.readable);
    const refused = (await s.client.callTool({
      name: "issues_get",
      arguments: { id: "zzzzzzzz" },
    })) as { isError?: boolean; content: { text: string }[] };
    expect(refused.isError).toBe(true);
    for (const c of refused.content) expect(c.text).not.toContain("Note:");
    const resource = await s.client.readResource({ uri: "issues://index" });
    expect(JSON.stringify(resource)).not.toContain("Note:");
  });

  it("words it neutrally when [setup.pins] pins a version", async () => {
    const repo = await repoWith({
      [ISSUES]: `${CONFIG}\n[setup.pins]\nissues = "0.12.0"\n`,
    });
    const baseline = await baselineOf(repo);
    const reg = await registry(tags("0.13.0"));
    const s = await serve(repo, { registryUrl: reg.url });
    await s.handle.versionCheckSettled();
    const answer = await listed(s.client);
    expect(answer.readable).toBe(
      `${baseline.readable}\n\nNote: @nikovirtala/ark 0.13.0 is available on latest (running pinned 0.12.0).`,
    );
    expect(answer.readable).not.toContain("behind");
    expect(answer.readable).not.toContain("restart");
    expect(answer.json).toBe(baseline.json);
    expect(answer.document).toBe(baseline.document);
  });

  it("words it neutrally when an MCP config pins an exact version", async () => {
    const repo = await repoWith({
      ".mcp.json": JSON.stringify({
        mcpServers: { ark: { command: "npx", args: ["-y", "@nikovirtala/ark@0.12.0", "mcp"] } },
      }),
    });
    const reg = await registry(tags("0.13.0"));
    const s = await serve(repo, { registryUrl: reg.url });
    await s.handle.versionCheckSettled();
    const { readable } = await listed(s.client);
    expect(readable).toContain("0.13.0 is available on latest (running pinned 0.12.0).");
    expect(readable).not.toContain("behind");
  });

  it("words it as behind when the MCP config follows latest, and when the caller says so", async () => {
    const repo = await repoWith({
      ".mcp.json": JSON.stringify({
        mcpServers: { ark: { command: "npx", args: ["-y", "@nikovirtala/ark@latest", "mcp"] } },
      }),
    });
    const reg = await registry(tags("0.13.0"));
    const unpinned = await serve(repo, { registryUrl: reg.url });
    await unpinned.handle.versionCheckSettled();
    expect((await listed(unpinned.client)).readable).toContain("is behind latest (0.13.0)");

    const pinned = await serve(repo, { registryUrl: reg.url, pinned: true });
    await pinned.handle.versionCheckSettled();
    expect((await listed(pinned.client)).readable).toContain("is available on latest");
  });

  it("says it is behind when it runs a pre-release of the version that is latest", async () => {
    const repo = await repoWith();
    const reg = await registry(tags("0.12.0"));
    const s = await serve(repo, { registryUrl: reg.url }, "0.12.0-next.1");
    await s.handle.versionCheckSettled();
    expect((await listed(s.client)).readable).toContain(
      "Note: @nikovirtala/ark 0.12.0-next.1 is behind latest (0.12.0)",
    );
  });
});

describe("a server that says nothing", () => {
  async function silentWith(answer: Answer, version = RUNNING) {
    const repo = await repoWith();
    const baseline = await baselineOf(repo);
    const reg = await registry(answer);
    const s = await serve(repo, { registryUrl: reg.url }, version);
    await s.handle.versionCheckSettled();
    expect(reg.requests).toHaveLength(1);
    expect(await listed(s.client)).toEqual(baseline);
    expect(s.warnings).toEqual([]);
  }

  it("when latest is the version it runs", () => silentWith(tags("0.12.0")));
  it("when it is ahead of latest", () => silentWith(tags("0.11.0")));
  it("when it runs a pre-release of a later version than latest", () =>
    silentWith(tags("0.11.0"), "0.12.0-next.1"));
  it("when it runs a pre-release newer than latest's", () =>
    silentWith(tags("0.12.0-next.1"), "0.12.0-next.2"));

  it.each([
    ["HTTP 500", { status: 500, body: "boom" }],
    ["HTTP 404", { status: 404, body: '{"error":"Not found"}' }],
    ["text that isn't JSON", { status: 200, body: "<html>captive portal</html>" }],
    ["an object without latest", { status: 200, body: "{}" }],
    ["a latest that isn't a version", tags("not-a-version")],
  ] as const)("on %s", (_what, answer) => silentWith(answer));

  it("offline, and starts at once", async () => {
    const repo = await repoWith();
    const baseline = await baselineOf(repo);
    const started = performance.now();
    const s = await serve(repo, { registryUrl: await closedPort() });
    expect(performance.now() - started).toBeLessThan(5000);
    await s.handle.versionCheckSettled();
    expect(await listed(s.client)).toEqual(baseline);
    expect(s.warnings).toEqual([]);
  });

  it("when the check is off, and then sends nothing", async () => {
    const repo = await repoWith();
    const reg = await registry(tags("9.9.9"));
    const s = await serve(repo, false);
    await s.handle.versionCheckSettled();
    expect((await listed(s.client)).readable).not.toContain("Note:");
    expect(reg.requests).toHaveLength(0);
  });
});

describe("a registry that doesn't answer", () => {
  it("never delays the first tool call, and ends with the server", async () => {
    const repo = await repoWith();
    const baseline = await baselineOf(repo);
    const reg = await registry("hang");
    const started = performance.now();
    const s = await serve(repo, { registryUrl: reg.url });
    await reg.requested;
    const first = await listed(s.client);
    const elapsed = performance.now() - started;
    // The registry holds the request for the timeout (5 s); the call takes what it takes without.
    expect(elapsed).toBeLessThan(1000);
    expect(first).toEqual(baseline);

    // Closing the connection ends the request: the registry sees the sender hang up.
    let settled = false;
    void s.handle.versionCheckSettled().then(() => {
      settled = true;
    });
    expect(settled).toBe(false);
    await s.close();
    await reg.hungUp;
    await s.handle.versionCheckSettled();
    expect(settled).toBe(true);
  });

  it("is given up after the timeout, and the server goes on without a notice", async () => {
    const repo = await repoWith();
    const reg = await registry("hang");
    const s = await serve(repo, { registryUrl: reg.url, timeoutMs: 50 });
    await s.handle.versionCheckSettled();
    await reg.hungUp;
    expect((await listed(s.client)).readable).not.toContain("Note:");
  });

  it("keeps whatever sets onclose after the server is built, and still ends the request", async () => {
    const repo = await repoWith();
    const reg = await registry("hang");
    const s = await serve(repo, { registryUrl: reg.url });
    await reg.requested;
    let called = 0;
    // What `serveMcpHandle` does after the handle is built.
    s.handle.server.server.onclose = () => {
      called++;
    };
    await s.close();
    expect(called).toBe(1);
    await reg.hungUp;
  });

  it("is ended too when the server can't be built", async () => {
    const repo = await repoWith();
    let signal: AbortSignal | null | undefined;
    const fetch = ((_url: unknown, init?: RequestInit) => {
      signal = init?.signal;
      return new Promise<Response>(() => {});
    }) as typeof globalThis.fetch;
    await expect(
      createArkMcpServer({
        cwd: repo.root,
        version: RUNNING,
        person: { email: "not an address" },
        fallbackAgent: null,
        gitEnv: repo.env,
        versionCheck: { fetch },
      }),
    ).rejects.toThrow(/email/);
    expect(signal?.aborted).toBe(true);
  });
});

describe("what the server sends", () => {
  it("is one GET for the package's dist-tags, whatever the repository and the caller are", async () => {
    const repo = await repoWith();
    const reg = await registry(tags("0.13.0"));
    const handle: ArkMcpServerHandle = (await serve(repo, { registryUrl: reg.url })).handle;
    await handle.versionCheckSettled();
    expect(reg.requests).toHaveLength(1);
    const [req] = reg.requests;
    expect(req?.method).toBe("GET");
    expect(req?.url).toBe("/-/package/@nikovirtala/ark/dist-tags");
    expect(req?.body).toBe("");
    const sent = JSON.stringify([req?.url, req?.headers, req?.body]);
    for (const secret of [repo.root, "alice@example.com", "mcp-test", "Login fails", "issues"]) {
      expect(sent).not.toContain(secret);
    }
    expect(Object.keys(req?.headers ?? {}).filter((h) => h.startsWith("x-"))).toEqual([]);
  });
});

describe("when the check runs", () => {
  /** Whatever asks `fetch` of this process while `body` runs. */
  async function fetched(body: () => Promise<void>): Promise<number> {
    const spy = vi.spyOn(globalThis, "fetch");
    try {
      await body();
      return spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
  }

  async function serveStdioLike(repo: TempRepo, env: NodeJS.ProcessEnv) {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const served = serveArkMcp({
      cwd: repo.root,
      env: { ...repo.env, ...env },
      version: RUNNING,
      stderr: { write: () => {} },
      transport: serverSide,
    });
    const client = new Client({ name: "mcp-test", version: "1" });
    await Promise.race([client.connect(clientSide), served]);
    cleanups.push(async () => {
      await client.close();
      await served;
    });
    return client;
  }

  it("never in createArkMcpServer unless it is asked to, as a host of createMcpHandler builds it", async () => {
    const repo = await repoWith();
    const count = await fetched(async () => {
      for (const versionCheck of [undefined, false] as const) {
        const handle = await createArkMcpServer({
          cwd: repo.root,
          version: RUNNING,
          person: { email: "alice@example.com" },
          fallbackAgent: null,
          gitEnv: repo.env,
          ...(versionCheck === undefined ? {} : { versionCheck }),
        });
        await handle.versionCheckSettled();
      }
    });
    expect(count).toBe(0);
  });

  it("in createArkMcpServer when it is given options", async () => {
    const repo = await repoWith();
    const reg = await registry(tags("0.13.0"));
    const s = await serve(repo, { registryUrl: reg.url });
    await s.handle.versionCheckSettled();
    expect(reg.requests).toHaveLength(1);
  });

  it("in serveArkMcp, which is what `ark mcp` runs, with ARK_REGISTRY_URL as the registry", async () => {
    const repo = await repoWith();
    const reg = await registry(tags("0.13.0"));
    const client = await serveStdioLike(repo, { ARK_REGISTRY_URL: reg.url });
    await vi.waitFor(async () => {
      expect((await listed(client)).readable).toContain("is behind latest (0.13.0)");
    });
    expect(reg.requests).toHaveLength(1);
  });

  it("in serveArkMcp even when ARK_REGISTRY_URL is unset, asking npm", async () => {
    const repo = await repoWith();
    const urls: string[] = [];
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      urls.push(String(input));
      return new Response("nope", { status: 404 });
    });
    try {
      const client = await serveStdioLike(repo, {});
      await vi.waitFor(() => expect(urls).toHaveLength(1));
      expect(urls[0]).toBe("https://registry.npmjs.org/-/package/@nikovirtala/ark/dist-tags");
      expect((await listed(client)).readable).not.toContain("Note:");
    } finally {
      spy.mockRestore();
    }
  });

  it.each(["off", "OFF", " Off "])("never in serveArkMcp with ARK_REGISTRY_URL=%j", async (off) => {
    const repo = await repoWith();
    const baseline = await baselineOf(repo);
    let client: Client | undefined;
    const count = await fetched(async () => {
      client = await serveStdioLike(repo, { ARK_REGISTRY_URL: off });
      expect(await listed(client as Client)).toEqual(baseline);
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(count).toBe(0);
  });
});
