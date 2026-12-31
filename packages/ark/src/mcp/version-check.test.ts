import { afterEach, describe, expect, it } from "vitest";
import {
  closedPort,
  type MockRegistry,
  startRegistry,
  tags,
} from "../test-support/mock-registry.js";
import {
  behindNotice,
  compareVersions,
  distTagsUrl,
  isVersion,
  startVersionCheck,
} from "./version-check.js";

// ARK-43, the check's half: the order of versions, and what the check asks, takes and says.

describe("compareVersions", () => {
  const ordered = ["0.1.0-next.1", "0.1.0", "0.1.1", "0.2.0", "0.12.0", "1.0.0", "10.0.0"];
  it("orders 0.1.0-next.1 < 0.1.0 < 0.1.1 < 0.2.0 < 0.12.0 and the rest, in every pair", () => {
    for (const [i, a] of ordered.entries()) {
      for (const [j, b] of ordered.entries()) {
        expect(compareVersions(a, b), `${a} ${b}`).toBe(Math.sign(i - j));
      }
    }
  });

  it("orders pre-releases by SemVer 2.0.0, section 11", () => {
    const list = [
      "1.0.0-alpha",
      "1.0.0-alpha.1",
      "1.0.0-alpha.beta",
      "1.0.0-beta",
      "1.0.0-beta.2",
      "1.0.0-beta.11",
      "1.0.0-rc.1",
      "1.0.0",
    ];
    for (const [i, a] of list.entries()) {
      for (const [j, b] of list.entries()) {
        expect(compareVersions(a, b), `${a} ${b}`).toBe(Math.sign(i - j));
      }
    }
    expect(compareVersions("1.0.0-9", "1.0.0-a")).toBe(-1);
  });

  it("ignores build metadata", () => {
    expect(compareVersions("1.0.0+a", "1.0.0+b")).toBe(0);
    expect(compareVersions("1.0.0+z", "1.0.1")).toBe(-1);
    expect(compareVersions("1.0.0-next.1+sha.5", "1.0.0-next.1")).toBe(0);
  });

  it("compares numbers of any length without rounding", () => {
    expect(compareVersions("1.0.99999999999999999999", "1.0.100000000000000000000")).toBe(-1);
    expect(compareVersions("9007199254740993.0.0", "9007199254740992.0.0")).toBe(1);
  });

  it.each([
    "",
    "1",
    "1.2",
    "1.2.3.4",
    "v1.2.3",
    "01.2.3",
    "1.02.3",
    "1.2.03",
    "1.2.3-",
    "1.2.3-01",
    "1.2.3-a..b",
    "1.2.3+",
    " 1.2.3",
    "1.2.3\n",
    "latest",
    "not-a-version",
  ])("returns null for %j, never throws", (bad) => {
    expect(isVersion(bad)).toBe(false);
    expect(compareVersions(bad, "1.0.0")).toBeNull();
    expect(compareVersions("1.0.0", bad)).toBeNull();
  });

  it.each([undefined, null, 1, {}, [], ["1.0.0"]])("returns null for the non-string %j", (bad) => {
    expect(compareVersions(bad, "1.0.0")).toBeNull();
    expect(isVersion(bad)).toBe(false);
  });
});

describe("behindNotice", () => {
  it("says the server is behind and what to do, for a channel", () => {
    expect(behindNotice({ running: "0.12.0", latest: "0.13.0", pinned: false })).toBe(
      "Note: @nikovirtala/ark 0.12.0 is behind latest (0.13.0); restart the MCP server to update.",
    );
  });

  it("says which version is newer and nothing is wrong, for a pin", () => {
    expect(behindNotice({ running: "0.12.0", latest: "0.13.0", pinned: true })).toBe(
      "Note: @nikovirtala/ark 0.13.0 is available on latest (running pinned 0.12.0).",
    );
  });
});

describe("startVersionCheck", () => {
  const registries: MockRegistry[] = [];
  afterEach(async () => {
    for (const r of registries.splice(0)) await r.close();
  });
  async function registry(answer: Parameters<typeof startRegistry>[0]) {
    const r = await startRegistry(answer);
    registries.push(r);
    return r;
  }
  async function noticeOf(running: string, answer: Parameters<typeof startRegistry>[0]) {
    const r = await registry(answer);
    const check = startVersionCheck(running, { registryUrl: r.url });
    await check.settled;
    return check.notice();
  }

  it("builds the one address it asks", () => {
    expect(distTagsUrl("https://registry.npmjs.org")).toBe(
      "https://registry.npmjs.org/-/package/@nikovirtala/ark/dist-tags",
    );
    expect(distTagsUrl("http://127.0.0.1:4873///")).toBe(
      "http://127.0.0.1:4873/-/package/@nikovirtala/ark/dist-tags",
    );
  });

  it("says nothing while the registry hasn't answered, and returns at once", async () => {
    const r = await registry("hang");
    const started = performance.now();
    const check = startVersionCheck("0.12.0", { registryUrl: r.url });
    expect(performance.now() - started).toBeLessThan(100);
    expect(check.notice()).toBeNull();
    await r.requested;
    expect(check.notice()).toBeNull();
    check.abort();
    await check.settled;
    expect(check.notice()).toBeNull();
  });

  it("says it is behind a newer latest", async () => {
    expect(await noticeOf("0.12.0", tags("0.13.0", { next: "0.14.0-next.1" }))).toBe(
      behindNotice({ running: "0.12.0", latest: "0.13.0", pinned: false }),
    );
  });

  it("words a pin neutrally", async () => {
    const r = await registry(tags("0.13.0"));
    const check = startVersionCheck("0.12.0", { registryUrl: r.url, pinned: true });
    await check.settled;
    expect(check.notice()).toBe(
      behindNotice({ running: "0.12.0", latest: "0.13.0", pinned: true }),
    );
  });

  it("says nothing when equal", async () => {
    expect(await noticeOf("0.12.0", tags("0.12.0"))).toBeNull();
  });

  it("says nothing when ahead, a release or a pre-release", async () => {
    expect(await noticeOf("0.12.0", tags("0.11.0"))).toBeNull();
    expect(await noticeOf("0.12.0-next.1", tags("0.11.0"))).toBeNull();
    expect(await noticeOf("0.13.0-next.4", tags("0.12.0"))).toBeNull();
  });

  it("says it is behind when it runs a pre-release of the version that is latest", async () => {
    expect(await noticeOf("0.12.0-next.1", tags("0.12.0"))).toBe(
      behindNotice({ running: "0.12.0-next.1", latest: "0.12.0", pinned: false }),
    );
  });

  it("says nothing when the version it runs isn't one", async () => {
    expect(await noticeOf("dev", tags("0.12.0"))).toBeNull();
  });

  it.each([
    ["HTTP 500", { status: 500, body: JSON.stringify({ latest: "9.9.9" }) }],
    ["HTTP 404", { status: 404, body: JSON.stringify({ latest: "9.9.9" }) }],
    ["HTTP 301", { status: 301, body: JSON.stringify({ latest: "9.9.9" }) }],
    ["text that isn't JSON", { status: 200, body: "latest: 9.9.9" }],
    ["an empty body", { status: 200, body: "" }],
    ["JSON null", { status: 200, body: "null" }],
    ["a JSON string", { status: 200, body: '"9.9.9"' }],
    ["a JSON array", { status: 200, body: '["9.9.9"]' }],
    ["an object without latest", { status: 200, body: "{}" }],
    ["a latest that isn't a string", tags(9)],
    ["a latest that is null", tags(null)],
    ["a latest that isn't a version", tags("not-a-version")],
    ["a latest with a v", tags("v9.9.9")],
    ["an empty latest", tags("")],
  ] as const)("says nothing for %s", async (_what, answer) => {
    expect(await noticeOf("0.12.0", answer)).toBeNull();
  });

  it("says nothing offline, and settles at once", async () => {
    const check = startVersionCheck("0.12.0", { registryUrl: await closedPort() });
    await check.settled;
    expect(check.notice()).toBeNull();
  });

  it("says nothing for an address that isn't one", async () => {
    for (const registryUrl of ["", "not a url", "ftp://127.0.0.1", "http://user:pw@127.0.0.1"]) {
      const check = startVersionCheck("0.12.0", { registryUrl });
      await check.settled;
      expect(check.notice(), registryUrl).toBeNull();
    }
  });

  it("says nothing when `fetch` throws or rejects with anything", async () => {
    for (const fetch of [
      () => {
        throw new Error("sync");
      },
      () => Promise.reject(new Error("async")),
      () => Promise.reject("not an error"),
      () => Promise.reject(undefined),
    ]) {
      const check = startVersionCheck("0.12.0", { fetch: fetch as typeof globalThis.fetch });
      await check.settled;
      expect(check.notice()).toBeNull();
    }
  });

  it("gives up after the timeout and says nothing", async () => {
    const r = await registry("hang");
    const check = startVersionCheck("0.12.0", { registryUrl: r.url, timeoutMs: 50 });
    const started = performance.now();
    await check.settled;
    expect(performance.now() - started).toBeLessThan(2000);
    expect(check.notice()).toBeNull();
    await r.hungUp;
  });

  it("ends a request that hangs when it is aborted, and the registry sees it hang up", async () => {
    const r = await registry("hang");
    const check = startVersionCheck("0.12.0", { registryUrl: r.url });
    await r.requested;
    check.abort();
    check.abort();
    await check.settled;
    await r.hungUp;
    expect(check.notice()).toBeNull();
  });

  it("sends one GET for the package's dist-tags and nothing else", async () => {
    const r = await registry(tags("0.13.0"));
    const check = startVersionCheck("0.12.0", { registryUrl: r.url });
    await check.settled;
    expect(r.requests).toHaveLength(1);
    const [req] = r.requests;
    expect(req?.method).toBe("GET");
    expect(req?.url).toBe("/-/package/@nikovirtala/ark/dist-tags");
    expect(req?.url).not.toContain("?");
    expect(req?.body).toBe("");
    // What Node's fetch adds by itself, and the one header we set. Nothing names the repository,
    // the user, the agent or the tool that asks.
    const names = Object.keys(req?.headers ?? {}).sort();
    expect(names).toEqual(
      [
        "accept",
        "accept-encoding",
        "accept-language",
        "connection",
        "host",
        "sec-fetch-mode",
        "user-agent",
      ].sort(),
    );
    expect(req?.headers.accept).toBe("application/json");
    expect(req?.headers["user-agent"]).toBe("node");
    expect(req?.headers.host).toBe(new URL(r.url).host);
  });

  it("doesn't follow a redirect", async () => {
    const target = await registry(tags("9.9.9"));
    const { createServer } = await import("node:http");
    const redirect = createServer((_req, res) => {
      res.writeHead(302, { location: `${target.url}/-/package/@nikovirtala/ark/dist-tags` });
      res.end();
    });
    await new Promise<void>((resolve) => redirect.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = redirect.address() as { port: number };
      const check = startVersionCheck("0.12.0", { registryUrl: `http://127.0.0.1:${port}` });
      await check.settled;
      expect(check.notice()).toBeNull();
      expect(target.requests).toHaveLength(0);
    } finally {
      await new Promise<void>((resolve) => redirect.close(() => resolve()));
    }
  });
});
