import { spawn } from "node:child_process";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { seedIssue } from "../kinds/issues/test-support/cli.js";
import {
  ARK_BIN,
  ARK_VERSION,
  type Connection,
  connect,
  requireBuilt,
  spawnEnv,
  text,
} from "../test-support/ark-mcp.js";
import {
  closedPort,
  type MockRegistry,
  startRegistry,
  tags,
} from "../test-support/mock-registry.js";

// ARK-43 end to end: the built `ark mcp` over real stdio, asking a registry on this machine.

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function repo(): Promise<TempRepo> {
  const r = await createTempRepo({
    files: { "README.md": "x\n", "docs/issues/issues.toml": "[policy]\nauto_commit = true\n" },
  });
  cleanups.push(() => r.dispose());
  await seedIssue(r, "Login fails");
  return r;
}

async function registry(answer: Parameters<typeof startRegistry>[0]): Promise<MockRegistry> {
  const r = await startRegistry(answer);
  cleanups.push(() => r.close());
  return r;
}

async function over(r: TempRepo, registryUrl: string): Promise<Connection> {
  const c = await connect(r, { transport: "stdio", env: { ARK_REGISTRY_URL: registryUrl } });
  cleanups.push(() => c.close());
  return c;
}

/** Calls `issues_list` until the notice shows, or `until` passes. */
async function listUntilNoted(c: Connection, until = 10_000) {
  const end = Date.now() + until;
  for (;;) {
    const r = await c.client.callTool({ name: "issues_list", arguments: {} });
    if (text(r).includes("Note:") || Date.now() > end) return r;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("ark mcp over stdio", { timeout: 60_000 }, () => {
  it("says it is behind a newer latest in the text, and not in the document", async () => {
    const r = await repo();
    const reg = await registry(tags("99.0.0"));
    const c = await over(r, reg.url);
    const answer = (await listUntilNoted(c)) as {
      content: { text: string }[];
      structuredContent: unknown;
    };
    expect(text(answer)).toContain(
      `Note: @nikovirtala/ark ${ARK_VERSION} is behind latest (99.0.0); restart the MCP server to update.`,
    );
    expect(answer.content[1]?.text).not.toContain("Note:");
    expect(JSON.stringify(answer.structuredContent)).not.toContain("99.0.0");
    expect(reg.requests).toHaveLength(1);
    expect(reg.requests[0]?.url).toBe("/-/package/@nikovirtala/ark/dist-tags");
    expect(c.stderr()).toBe("");
  });

  it("says nothing when it is current, and nothing is written to stderr", async () => {
    const r = await repo();
    const reg = await registry(tags(ARK_VERSION));
    const c = await over(r, reg.url);
    await reg.requested;
    const answer = await listUntilNoted(c, 500);
    expect(text(answer)).not.toContain("Note:");
    expect(c.stderr()).toBe("");
  });

  it("says nothing with ARK_REGISTRY_URL=off, and the registry it would have asked sees nothing", async () => {
    const r = await repo();
    const reg = await registry(tags("99.0.0"));
    // `off` is no address, so the registry is only here to show that nothing else reaches it.
    const c = await over(r, "off");
    const answer = await listUntilNoted(c, 500);
    expect(text(answer)).not.toContain("Note:");
    expect(reg.requests).toHaveLength(0);
    expect(c.stderr()).toBe("");
  });

  it("says nothing and serves at once when the registry is unreachable", async () => {
    const r = await repo();
    const started = performance.now();
    const c = await over(r, await closedPort());
    const answer = await c.client.callTool({ name: "issues_list", arguments: {} });
    expect(text(answer)).not.toContain("Note:");
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(c.stderr()).toBe("");
  });

  it("serves a first call without waiting for a registry that never answers", async () => {
    const r = await repo();
    const reg = await registry("hang");
    const c = await over(r, reg.url);
    await reg.requested;
    const started = performance.now();
    const answer = await c.client.callTool({ name: "issues_list", arguments: {} });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(text(answer)).not.toContain("Note:");
  });

  it("exits on end of input at once, while the registry holds its request", async () => {
    const r = await repo();
    const reg = await registry("hang");
    const child = spawn(process.execPath, [requireBuilt(ARK_BIN), "mcp"], {
      cwd: r.root,
      env: spawnEnv(r, { ARK_REGISTRY_URL: reg.url }),
      stdio: ["pipe", "pipe", "pipe"],
    });
    cleanups.push(async () => void child.kill("SIGKILL"));
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    const exited = new Promise<number | null>((resolve) =>
      child.on("exit", (code) => resolve(code)),
    );
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "t", version: "1" },
        },
      })}\n`,
    );
    await reg.requested;
    for (let i = 0; i < 200 && !stdout.includes('"id":1'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(stdout).toContain('"id":1');
    const ended = performance.now();
    child.stdin.end();
    expect(await exited).toBe(0);
    // The request would otherwise hold the process for the timeout (5 s).
    expect(performance.now() - ended).toBeLessThan(3000);
    await reg.hungUp;
    expect(stderr).toBe("");
  });
});
