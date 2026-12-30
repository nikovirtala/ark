import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  type LocalRegistry,
  localRegistry,
  type RegistryPackage,
} from "../testing/local-registry.js";

/**
 * `scripts/promote.mjs` and `.github/workflows/promote.yml` (ADR-0029, ADR-0031, ?130). Each test
 * runs the script the workflow runs, as a process, against a registry on this machine and a
 * small server that stands for GitHub's API, with the npm version the workflow installs
 * (installed once into a directory of its own, as the parity check installs the published 0.12.0).
 * The ring, GitHub and the registry are stand-ins on this machine. The one thing that reaches the
 * network is that install of npm from the real registry, once per checkout (`pinnedNpm`); with no
 * network and no earlier install, `beforeAll` fails and says so.
 */
const run = promisify(execFile);
const SCRIPT = new URL("../../../../scripts/promote.mjs", import.meta.url);
/** The repository's root. */
const ROOT = new URL("../", SCRIPT);
interface Check {
  readonly id: string;
  applies(ctx: unknown): boolean;
  run(ctx: unknown): Promise<{ ok: true } | { ok: false; reason: string }>;
}
const promote = (await import(SCRIPT.href)) as {
  SCOPE: string;
  PACKAGES: Record<string, { ring: boolean }>;
  DIRECTIONS: string[];
  MIN_NPM: string;
  compareVersions(a: string, b: string): number;
  parseVersion(text: string): unknown;
  parseFactory(text: string): Record<string, string | number>;
  ringConfigEntries(pkg: string, text: string): { entries: string[]; problems: string[] };
  clean(text: unknown, max?: number): string;
  logLine(line: unknown): { log: string; summary: string };
  runChecks(checks: Check[], ctx: unknown): Promise<unknown[]>;
  readTags(
    registry: string,
    name: string,
    fetchImpl?: typeof fetch,
    timeoutMs?: number,
  ): Promise<{ exists: boolean; tags: Record<string, string> }>;
  readRegistry(
    registry: string,
    name: string,
    fetchImpl?: typeof fetch,
    timeoutMs?: number,
  ): Promise<{ exists: boolean; tags: Record<string, string>; versions: Record<string, unknown> }>;
};

const WORKFLOW_TEXT = readFileSync(new URL(".github/workflows/promote.yml", ROOT), "utf8");
/** The npm the workflow installs. */
const NPM_VERSION = /npm install --global npm@(\d+\.\d+\.\d+)\b/.exec(WORKFLOW_TEXT)?.[1] ?? "";

/**
 * Where the workflow's npm is kept between runs: inside this checkout (`node_modules/.cache`),
 * which belongs to whoever runs the tests. The shared temporary directory is not used: a directory
 * there with a name anyone can predict could be made by another user, and `npm` from it would run
 * with this user's rights.
 */
const NPM_CACHE = new URL(`node_modules/.cache/ark-promote-npm-${NPM_VERSION}`, ROOT).pathname;

/** Whether `dir` is ours alone: owned by this user, and not writable by group or others. */
function isPrivate(dir: string): boolean {
  const { uid, mode } = statSync(dir);
  const me = process.getuid?.();
  return (me === undefined || uid === me) && (mode & 0o022) === 0;
}

/**
 * The workflow's npm, installed once into a directory of its own (reused by later runs), so that
 * the tests run that version and the repository's own npm, which the runner decides, stays out of
 * it. Returns the path of its `npm-cli.js`.
 *
 * A directory left by an earlier run is used only when it is ours alone (`isPrivate`: owned by this
 * user, closed to group and others, as the install below leaves it); otherwise it is removed and
 * installed again. An install that fails leaves nothing behind.
 */
async function pinnedNpm(): Promise<string> {
  const cli = join(NPM_CACHE, "node_modules", "npm", "bin", "npm-cli.js");
  if (existsSync(NPM_CACHE)) {
    if (existsSync(cli) && isPrivate(NPM_CACHE)) return cli;
    await rm(NPM_CACHE, { recursive: true, force: true });
  }
  await mkdir(dirname(NPM_CACHE), { recursive: true });
  const staging = await mkdtemp(`${NPM_CACHE}-`);
  try {
    await writeFile(join(staging, "package.json"), '{"private":true}\n');
    await run(
      "npm",
      ["install", "--no-audit", "--no-fund", "--ignore-scripts", `npm@${NPM_VERSION}`],
      { cwd: staging },
    );
    await chmod(staging, 0o700);
    try {
      await rename(staging, NPM_CACHE);
    } catch {
      // Another worker installed it first; theirs stays, and ours goes in the `finally`.
    }
  } catch (err) {
    throw new Error(
      `can't install npm@${NPM_VERSION} for the tests, which needs the network once: ${(err as Error).message}`,
    );
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return cli;
}

const FACTORY = readFileSync(new URL("factory.toml", ROOT), "utf8");

let scratch: string;
let shim: string;
beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "promote-"));
  // `npm` on the PATH of the script is the pinned one.
  shim = join(scratch, "bin");
  await mkdir(shim);
  await writeFile(
    join(shim, "npm"),
    `#!/bin/sh\nexec "${process.execPath}" "${await pinnedNpm()}" "$@"\n`,
  );
  await chmod(join(shim, "npm"), 0o755);
}, 300_000);
afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

const ADR = "@nikovirtala/adr";

interface Seed {
  /** Every published version; the registry puts the last one on `latest`, so `latest` is moved last. */
  readonly versions: string[];
  readonly latest?: string;
  readonly next?: string;
  readonly deprecated?: Record<string, string>;
}

interface Fixture {
  readonly registry: LocalRegistry;
  /** The writes the seeding made, which no refusal adds to. */
  readonly baseline: number;
  readonly name: string;
  /** The writes since the seeding. */
  newWrites(): string[];
  /** The requests since the seeding. */
  newRequests(): string[];
  setTag(tag: string, version: string): Promise<void>;
}

async function setTagOn(registry: LocalRegistry, name: string, tag: string, version: string) {
  const res = await fetch(
    `${registry.url}/-/package/${encodeURIComponent(name)}/dist-tags/${tag}`,
    {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(version),
    },
  );
  expect(res.status).toBe(200);
}

async function fixture(seed: Seed, name = ADR): Promise<Fixture> {
  const latest = seed.latest ?? seed.versions.at(-1);
  const ordered = [...seed.versions.filter((v) => v !== latest), ...(latest ? [latest] : [])];
  const packages: RegistryPackage[] = ordered.map((version) => ({
    name,
    version,
    manifest: {
      name,
      version,
      ...(seed.deprecated?.[version] ? { deprecated: seed.deprecated[version] } : {}),
    },
    tarball: new Uint8Array(),
  }));
  const registry = await localRegistry(packages);
  if (seed.next !== undefined) await setTagOn(registry, name, "next", seed.next);
  const baseline = registry.writes.length;
  const requestsBaseline = registry.requests.length;
  return {
    registry,
    baseline,
    name,
    newWrites: () => registry.writes.slice(baseline),
    newRequests: () => registry.requests.slice(requestsBaseline),
    setTag: (tag, version) => setTagOn(registry, name, tag, version),
  };
}

interface Ring {
  readonly url: string;
  readonly requests: string[];
  readonly auth: (string | undefined)[];
  close(): Promise<void>;
}

/**
 * A stand-in for GitHub's API: `repo`'s default branch, and the text of each of `files` there
 * (a number is the status to answer instead). A file that isn't listed is 404.
 */
async function ringServer(
  files: Record<string, string | number>,
  o: { repo?: string; branch?: string } = {},
): Promise<Ring> {
  const repo = o.repo ?? "nikovirtala/kiro-remote";
  const branch = o.branch ?? "trunk";
  const requests: string[] = [];
  const auth: (string | undefined)[] = [];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    requests.push(`${url.pathname}${url.search}`);
    auth.push(req.headers.authorization);
    const send = (status: number, body: string) => {
      res.writeHead(status, { "content-type": "text/plain" });
      res.end(body);
    };
    if (url.pathname === `/repos/${repo}`)
      return send(200, JSON.stringify({ default_branch: branch }));
    const prefix = `/repos/${repo}/contents/`;
    if (url.pathname.startsWith(prefix) && url.searchParams.get("ref") === branch) {
      const file = files[url.pathname.slice(prefix.length)];
      if (typeof file === "string") return send(200, file);
      if (typeof file === "number") return send(file, "no");
    }
    send(404, "not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    auth,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

interface ProxyOptions {
  /** Answers a request instead of the registry. `body` is the request's body. */
  readonly intercept?: (
    req: IncomingMessage,
    body: Buffer,
  ) => { status: number; body: string } | undefined;
  /** Changes the JSON of a GET before the client gets it; `path` is the decoded path. */
  readonly rewrite?: (path: string, doc: Record<string, unknown>) => void;
}

/** A server in front of `registry` that passes requests on, and lets a test change what it sees. */
async function proxyServer(registry: LocalRegistry, o: ProxyOptions = {}) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const answer = o.intercept?.(req, body);
    if (answer !== undefined) {
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(answer.body);
      return;
    }
    const upstream = await fetch(`${registry.url}${req.url}`, {
      method: req.method ?? "GET",
      headers: { "content-type": "application/json" },
      ...(req.method === "GET" ? {} : { body }),
    });
    let text = await upstream.text();
    const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
    if (req.method === "GET" && o.rewrite !== undefined && upstream.ok) {
      const doc = JSON.parse(text) as Record<string, unknown>;
      o.rewrite(path, doc);
      text = JSON.stringify(doc);
    }
    res.writeHead(upstream.status, { "content-type": "application/json" });
    res.end(text);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

const mcp = (pkg: string, spec: string, extra: Record<string, unknown> = {}) =>
  `${JSON.stringify({ mcpServers: { [pkg]: { command: "npx", args: ["-y", spec, "mcp"], ...extra } } })}\n`;
const RING_OK = {
  ".mcp.json": mcp("adr", `${ADR}@next`),
  ".kiro/settings/mcp.json": mcp("adr", `${ADR}@next`),
};

/** A directory with factory.toml, and optionally a stand-in for the `issues` that an install links. */
async function workdir(o: { factory?: string; issues?: string } = {}): Promise<string> {
  const dir = await mkdtemp(join(scratch, "cwd-"));
  await writeFile(join(dir, "factory.toml"), o.factory ?? FACTORY);
  if (o.issues !== undefined) {
    await mkdir(join(dir, "node_modules/.bin"), { recursive: true });
    const bin = join(dir, "node_modules/.bin/issues");
    await writeFile(bin, `#!/usr/bin/env node\n${o.issues}`);
    await chmod(bin, 0o755);
  }
  return dir;
}

interface Result {
  readonly code: number;
  readonly output: string;
  readonly outputs: Record<string, string>;
  readonly summary: string;
}

interface Call {
  readonly pkg?: string;
  readonly version: string;
  readonly direction?: string;
  readonly note?: string;
  readonly expectedLatest?: string | undefined;
  readonly registry: string;
  readonly ring?: string;
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  readonly path?: string;
}

/** Runs `check` or `move` the way the workflow's steps do: inputs in the environment. */
async function script(command: "check" | "move", c: Call): Promise<Result> {
  const dir = await mkdtemp(join(scratch, "run-"));
  const out = join(dir, "output");
  const summary = join(dir, "summary");
  await writeFile(out, "");
  await writeFile(summary, "");
  await writeFile(join(dir, "npmrc"), `//${new URL(c.registry).host}/:_authToken=test\n`);
  const env: Record<string, string> = {
    PATH: c.path ?? `${shim}:${dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: dir,
    npm_config_registry: `${c.registry}/`,
    npm_config_userconfig: join(dir, "npmrc"),
    npm_config_cache: join(dir, "cache"),
    npm_config_update_notifier: "false",
    GITHUB_OUTPUT: out,
    GITHUB_STEP_SUMMARY: summary,
    ...(c.ring === undefined ? {} : { GITHUB_API_URL: c.ring }),
    PACKAGE: c.pkg ?? "adr",
    VERSION: c.version,
    DIRECTION: c.direction ?? "promote",
    RING_NOTE: c.note ?? "",
    EXPECTED_LATEST: c.expectedLatest ?? "",
    PROMOTE_VERIFY_INTERVAL_MS: "20",
    PROMOTE_VERIFY_LIMIT_MS: "5000",
    ...c.env,
  };
  const cwd = c.cwd ?? (await workdir());
  let code = 0;
  let output = "";
  try {
    const r = await run(process.execPath, [SCRIPT.pathname, command], { cwd, env });
    output = r.stdout + r.stderr;
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string };
    code = err.code ?? 1;
    output = (err.stdout ?? "") + (err.stderr ?? "");
  }
  const outputs = Object.fromEntries(
    (await readFile(out, "utf8"))
      .split("\n")
      .filter((l) => l.includes("="))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
  return { code, output, outputs, summary: await readFile(summary, "utf8") };
}

/** What the workflow does: `check`, and when it passes and changes something, `move`. */
async function workflowRun(c: Call): Promise<{ check: Result; move?: Result }> {
  const check = await script("check", c);
  if (check.code !== 0 || check.outputs.noop !== "false") return { check };
  return { check, move: await script("move", { ...c, expectedLatest: check.outputs.from ?? "" }) };
}

const refused = (r: Result, id: string) => expect(r.output).toContain(`REFUSED  ${id}`);

describe("promote: the moves", () => {
  it("promotes the version on next, with the ring's checks passed, and says how to move back", async () => {
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.1.0", next: "0.2.0" });
    const ring = await ringServer(RING_OK);
    try {
      const call: Call = {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: "kiro-remote ran it for two days, no reports",
        env: { GITHUB_TOKEN: "t0ken" },
      };
      const check = await script("check", call);
      expect(check.code, check.output).toBe(0);
      expect(check.outputs).toMatchObject({ noop: "false", package: "adr", from: "0.1.0" });
      expect(fx.newWrites(), "the check writes nothing").toEqual([]);
      const r = {
        check,
        move: await script("move", { ...call, expectedLatest: check.outputs.from }),
      };
      expect(r.move?.code, r.move?.output).toBe(0);
      expect(fx.newWrites()).toEqual([`PUT /-/package/${ADR}/dist-tags/latest`]);
      expect(fx.registry.distTags(ADR)).toEqual({ latest: "0.2.0", next: "0.2.0" });
      expect(r.move?.outputs).toEqual({
        moved: "true",
        package: "adr",
        from: "0.1.0",
        to: "0.2.0",
      });
      expect(r.move?.summary).toContain("Moved latest of @nikovirtala/adr from 0.1.0 to 0.2.0");
      expect(r.move?.summary).toContain(
        "gh workflow run promote.yml -f package=adr -f version=0.1.0 -f direction=move-back",
      );
      // After a move back, `next` still names the bad version: say how to deprecate it.
      expect(r.move?.summary).toContain("deprecate the bad version, so that no promotion takes it");
      expect(r.move?.summary).toContain(`npm deprecate ${ADR}@0.2.0 "REASON"`);
      // The ring's files are read from its default branch, with the token.
      expect(ring.requests).toContain(
        "/repos/nikovirtala/kiro-remote/contents/.mcp.json?ref=trunk",
      );
      expect(new Set(ring.auth)).toEqual(new Set(["Bearer t0ken"]));
      // The ring's line and the open issues are printed, and don't decide.
      expect(r.check.output).toContain('Ring note (nikovirtala/kiro-remote): "kiro-remote ran it');
      expect(r.check.output).toContain("Silence from the ring is shown here and not judged");
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("moves back to an older release, with nothing asked about the ring", async () => {
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.2.0", next: "0.2.0" });
    try {
      // The ring's address is closed, and no note is given.
      const r = await workflowRun({
        version: "0.1.0",
        direction: "move-back",
        registry: fx.registry.url,
        ring: "http://127.0.0.1:1",
      });
      expect(r.move?.code, r.move?.output).toBe(0);
      expect(fx.registry.distTags(ADR)).toEqual({ latest: "0.1.0", next: "0.2.0" });
      expect(r.move?.outputs).toEqual({
        moved: "true",
        package: "adr",
        from: "0.2.0",
        to: "0.1.0",
      });
      expect(r.move?.summary).toContain("-f version=0.2.0 -f direction=promote");
      expect(r.check.output).not.toContain("Ring note");
    } finally {
      await fx.registry.close();
    }
  }, 60_000);

  it("changes nothing, and is green, when latest already names the version", async () => {
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.2.0", next: "0.2.0" });
    try {
      for (const direction of ["promote", "move-back"]) {
        const r = await workflowRun({ version: "0.2.0", direction, registry: fx.registry.url });
        expect(r.check.code, r.check.output).toBe(0);
        expect(r.check.outputs.noop).toBe("true");
        expect(r.check.output).toContain("latest already names 0.2.0: nothing to change.");
        expect(r.move).toBeUndefined();
        // `move` on its own, when the checks saw the same version.
        const m = await script("move", {
          version: "0.2.0",
          direction,
          registry: fx.registry.url,
          expectedLatest: "0.2.0",
        });
        expect(m.code, m.output).toBe(0);
        expect(m.outputs).toEqual({ moved: "false" });
      }
      expect(fx.newWrites()).toEqual([]);
    } finally {
      await fx.registry.close();
    }
  }, 60_000);

  it("promotes a package with no ring without asking the ring", async () => {
    const name = "@nikovirtala/deployment";
    const fx = await fixture(
      { versions: ["0.1.0", "0.1.1"], latest: "0.1.0", next: "0.1.1" },
      name,
    );
    try {
      const r = await workflowRun({
        pkg: "deployment",
        version: "0.1.1",
        registry: fx.registry.url,
        ring: "http://127.0.0.1:1",
      });
      expect(r.move?.code, r.move?.output).toBe(0);
      expect(fx.registry.distTags(name)).toEqual({ latest: "0.1.1", next: "0.1.1" });
    } finally {
      await fx.registry.close();
    }
  }, 60_000);

  it("promotes a first version over the placeholder 0.0.0", async () => {
    const fx = await fixture({ versions: ["0.0.0", "0.1.0"], latest: "0.0.0", next: "0.1.0" });
    const ring = await ringServer(RING_OK);
    try {
      const r = await workflowRun({
        version: "0.1.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: "ok",
      });
      expect(r.move?.code, r.move?.output).toBe(0);
      expect(fx.registry.distTags(ADR)?.latest).toBe("0.1.0");
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("reads the ring from factory.toml", async () => {
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.1.0", next: "0.2.0" });
    const ring = await ringServer(RING_OK, { repo: "someone/else", branch: "main" });
    try {
      const cwd = await workdir({
        factory: FACTORY.replace("nikovirtala/kiro-remote", "someone/else"),
      });
      const r = await script("check", {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: "x",
        cwd,
      });
      expect(r.code, r.output).toBe(0);
      expect(ring.requests[0]).toBe("/repos/someone/else");
      expect(r.output).toContain("Ring note (someone/else)");
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("prints the open issues that name the package or the version", async () => {
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.1.0", next: "0.2.0" });
    const ring = await ringServer(RING_OK);
    try {
      const issues = `
        const needle = process.argv[3];
        const hit = needle === "@nikovirtala/adr" ? [{ issue: { display: "?7", title: "adr_propose hangs" } }]
          : needle === "0.2.0" ? [{ issue: { display: "?9", title: "0.2.0 writes a new field" } }] : [];
        console.log(JSON.stringify({ results: hit }));`;
      const cwd = await workdir({ issues });
      const r = await script("check", {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: "x",
        cwd,
      });
      expect(r.code, r.output).toBe(0);
      expect(r.output).toContain("- ?7 adr_propose hangs");
      expect(r.output).toContain("- ?9 0.2.0 writes a new field");
      // Without the issues CLI the list is missing, and the checks still decide alone.
      const bare = await script("check", {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: "x",
      });
      expect(bare.code, bare.output).toBe(0);
      expect(bare.output).toContain("couldn't list the open issues");
      expect(bare.output).toContain("or 0.2.0: unknown, the list failed");
      expect(r.output).toContain("or 0.2.0: ");
      expect(r.output).not.toContain("unknown");
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("lists the open issues with the workspace's own issues tool, found by name", async () => {
    // Not a stand-in: the repository's install links `issues` into node_modules/.bin. A move of the tool's files that breaks the lookup
    // shows here, as "couldn't list the open issues".
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.1.0", next: "0.2.0" });
    const ring = await ringServer(RING_OK);
    try {
      const r = await script("check", {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: "x",
        cwd: fileURLToPath(ROOT),
      });
      expect(r.code, r.output).toBe(0);
      expect(r.output).not.toContain("couldn't list the open issues");
      expect(r.output).not.toContain("unknown, the list failed");
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);
});

interface Case {
  readonly id: string;
  readonly seed: Seed;
  readonly call: Partial<Call>;
  readonly ring?: Record<string, string | number>;
  /** Also asked again by `move`, with no ring at all. */
  readonly again?: boolean;
  readonly says: string;
}

const PROMOTABLE: Seed = { versions: ["0.1.0", "0.2.0"], latest: "0.1.0", next: "0.2.0" };
const BACK: Seed = {
  versions: ["0.0.0", "0.1.0", "0.2.0", "0.3.0-rc.1"],
  latest: "0.2.0",
  next: "0.3.0-rc.1",
};
const NOTE = "ran for a day";

const CASES: Case[] = [
  {
    id: "version-exists",
    seed: PROMOTABLE,
    call: { version: "0.9.9", note: NOTE },
    ring: RING_OK,
    again: true,
    says: "isn't on the registry",
  },
  {
    id: "version-exists",
    seed: BACK,
    call: { version: "0.1.5", direction: "move-back" },
    again: true,
    says: "was never published",
  },
  {
    id: "is-on-next",
    seed: { ...PROMOTABLE, versions: ["0.1.0", "0.1.5", "0.2.0"] },
    call: { version: "0.1.5", note: NOTE },
    ring: RING_OK,
    again: true,
    says: "`next` names 0.2.0, not 0.1.5",
  },
  {
    id: "not-deprecated",
    seed: { ...PROMOTABLE, deprecated: { "0.2.0": "broken, use 0.2.1" } },
    call: { version: "0.2.0", note: NOTE },
    ring: RING_OK,
    again: true,
    says: "broken, use 0.2.1",
  },
  {
    id: "not-deprecated",
    seed: { ...BACK, deprecated: { "0.1.0": "bad" } },
    call: { version: "0.1.0", direction: "move-back" },
    again: true,
    says: "0.1.0 is deprecated",
  },
  {
    id: "not-a-prerelease",
    seed: { versions: ["0.1.0", "0.3.0-rc.1"], latest: "0.1.0", next: "0.3.0-rc.1" },
    call: { version: "0.3.0-rc.1", note: NOTE },
    ring: RING_OK,
    again: true,
    says: "is a prerelease",
  },
  {
    id: "newer-than-latest",
    seed: { versions: ["0.1.0", "0.2.0"], latest: "0.2.0", next: "0.1.0" },
    call: { version: "0.1.0", note: NOTE },
    ring: RING_OK,
    again: true,
    says: "isn't newer than latest (0.2.0)",
  },
  {
    id: "not-a-placeholder-or-prerelease",
    seed: BACK,
    call: { version: "0.0.0", direction: "move-back" },
    again: true,
    says: "placeholder or a prerelease",
  },
  {
    id: "not-a-placeholder-or-prerelease",
    seed: { ...BACK, versions: [...BACK.versions, "0.1.0-rc.1"] },
    call: { version: "0.1.0-rc.1", direction: "move-back" },
    again: true,
    says: "placeholder or a prerelease",
  },
  {
    id: "older-than-latest",
    seed: { ...BACK, versions: [...BACK.versions, "0.3.0"] },
    call: { version: "0.3.0", direction: "move-back" },
    again: true,
    says: "isn't older than latest (0.2.0)",
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: {
      ".mcp.json": mcp("adr", `${ADR}@0.12.0`),
      ".kiro/settings/mcp.json": mcp("adr", `${ADR}@0.12.0`),
    },
    says: `Change each one to ${ADR}@next`,
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: {
      ".mcp.json": mcp("adr", `${ADR}@next`),
      ".kiro/settings/mcp.json": mcp("adr", `${ADR}@latest`),
    },
    says: `.kiro/settings/mcp.json: entry "adr" runs ${ADR}@latest`,
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: { ".mcp.json": mcp("adr", `${ADR}@next`, { disabled: true }) },
    says: `entry "adr" is disabled`,
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: { ".mcp.json": mcp("issues", "@nikovirtala/issues@next") },
    says: "has no entry for @nikovirtala/adr",
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: {},
    says: "has no entry for @nikovirtala/adr",
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: { ".mcp.json": "{ not json" },
    says: "couldn't get the answer",
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: { ".mcp.json": 500, ".kiro/settings/mcp.json": mcp("adr", `${ADR}@next`) },
    says: "GitHub answered 500",
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: {
      ".mcp.json": `${JSON.stringify({ mcpServers: { adr: { command: "npx", args: [`--package=${ADR}@0.12.0`, "adr", "mcp"] } } })}\n`,
    },
    says: `entry "adr" runs ${ADR}@0.12.0`,
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: { ".mcp.json": mcp("adr", `${ADR}@next-foo`) },
    says: `entry "adr" runs ${ADR}@next-foo`,
  },
  {
    id: "ring-runs-next",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: NOTE },
    ring: {
      ".mcp.json": mcp("adr", `${ADR}@next`),
      ".kiro/settings/mcp.json": `{"mcpServers":{"adr":"npx ${ADR}@next"}}`,
    },
    says: `entry "adr" can't be read`,
  },
  {
    id: "ring-note",
    seed: PROMOTABLE,
    call: { version: "0.2.0", note: "  " },
    ring: RING_OK,
    says: "the ring_note input is empty",
  },
];

describe("promote: each refusal, with no write", () => {
  it.each(CASES)(
    "refuses by name: $id, $says",
    async (c) => {
      const fx = await fixture(c.seed);
      const ring = await ringServer(c.ring ?? {});
      try {
        const call: Call = { version: "0", ...c.call, registry: fx.registry.url, ring: ring.url };
        const checked = await script("check", call);
        expect(checked.code, checked.output).toBe(1);
        refused(checked, c.id);
        expect(checked.output).toContain(c.says);
        expect(checked.output).toContain("Nothing was moved.");
        expect(checked.outputs.noop).toBeUndefined();
        expect(fx.newWrites()).toEqual([]);
        if (c.again) {
          // `move` asks the registry's checks again, so a run that skipped `check` stops too.
          const moved = await script("move", {
            ...call,
            ring: "http://127.0.0.1:1",
            expectedLatest: c.seed.latest,
          });
          expect(moved.code, moved.output).toBe(1);
          refused(moved, c.id);
          expect(moved.outputs.moved).toBeUndefined();
          expect(fx.newWrites()).toEqual([]);
        }
      } finally {
        await ring.close();
        await fx.registry.close();
      }
    },
    60_000,
  );

  it("shows every reason in one run", async () => {
    const fx = await fixture({
      versions: ["0.1.0", "0.1.5", "0.2.0"],
      latest: "0.1.0",
      next: "0.2.0",
      deprecated: { "0.1.5": "no" },
    });
    const ring = await ringServer({ ".mcp.json": mcp("adr", `${ADR}@0.12.0`) });
    try {
      const r = await script("check", {
        version: "0.1.5",
        registry: fx.registry.url,
        ring: ring.url,
      });
      expect(r.code).toBe(1);
      for (const id of ["is-on-next", "not-deprecated", "ring-runs-next", "ring-note"])
        refused(r, id);
      expect(r.output).toContain("ok       version-exists");
      expect(r.output).toContain("4 check(s) refused");
      expect(fx.newWrites()).toEqual([]);
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("refuses when the registry can't be read", async () => {
    const r = await script("check", {
      version: "0.2.0",
      registry: "http://127.0.0.1:1",
      note: NOTE,
    });
    expect(r.code).toBe(1);
    expect(r.output).toContain("REFUSED  registry: couldn't read @nikovirtala/adr");
    const m = await script("move", { version: "0.2.0", registry: "http://127.0.0.1:1" });
    expect(m.code).toBe(1);
  }, 60_000);

  it("refuses a move back when latest names nothing", async () => {
    const registry = await localRegistry([]);
    try {
      const r = await script("check", {
        version: "0.1.0",
        direction: "move-back",
        registry: registry.url,
      });
      expect(r.code).toBe(1);
      refused(r, "version-exists");
      expect(r.output).toContain("isn't on the registry");
      expect(registry.writes).toEqual([]);
    } finally {
      await registry.close();
    }
  }, 60_000);

  it("refuses inputs of the wrong form before it asks the registry", async () => {
    const fx = await fixture(PROMOTABLE);
    try {
      const bad: Partial<Call>[] = [
        { pkg: "ledger" },
        { pkg: "adr; rm -rf /" },
        { pkg: "../adr" },
        { version: "next" },
        { version: "0.2" },
        { version: "v0.2.0" },
        { version: "0.2.0 " + "&& echo" },
        { version: "01.2.0" },
        { direction: "rollback" },
        { note: "one\ntwo" },
        { note: "x".repeat(501) },
      ];
      for (const b of bad) {
        const r = await script("check", {
          version: "0.2.0",
          registry: fx.registry.url,
          note: NOTE,
          ...b,
        });
        expect(r.code, JSON.stringify(b)).toBe(1);
        expect(r.output).toContain("REFUSED  inputs:");
        const m = await script("move", { version: "0.2.0", registry: fx.registry.url, ...b });
        expect(m.code, JSON.stringify(b)).toBe(1);
      }
      expect(fx.newRequests()).toEqual([]);
      expect(fx.newWrites()).toEqual([]);
    } finally {
      await fx.registry.close();
    }
  }, 120_000);

  it("refuses a run that isn't a person's dispatch on main", async () => {
    const fx = await fixture(PROMOTABLE);
    const ring = await ringServer(RING_OK);
    try {
      for (const env of [
        { GITHUB_REF: "refs/heads/feature", GITHUB_EVENT_NAME: "workflow_dispatch" },
        { GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "push" },
      ]) {
        const call = {
          version: "0.2.0",
          registry: fx.registry.url,
          ring: ring.url,
          note: NOTE,
          env,
        };
        for (const command of ["check", "move"] as const) {
          const r = await script(command, { ...call, expectedLatest: "0.1.0" });
          expect(r.code, r.output).toBe(1);
          expect(r.output).toContain("REFUSED  inputs:");
        }
      }
      const ok = await script("check", {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: NOTE,
        env: { GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "workflow_dispatch" },
      });
      expect(ok.code, ok.output).toBe(0);
      expect(fx.newWrites()).toEqual([]);
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("refuses an npm that can't move a tag with OIDC", async () => {
    const fx = await fixture(PROMOTABLE);
    const old = join(scratch, "old-npm");
    await mkdir(old, { recursive: true });
    await writeFile(join(old, "npm"), "#!/bin/sh\necho 11.20.0\n");
    await chmod(join(old, "npm"), 0o755);
    try {
      const r = await script("move", {
        version: "0.2.0",
        registry: fx.registry.url,
        expectedLatest: "0.1.0",
        path: `${old}:/usr/bin:/bin`,
      });
      expect(r.code).toBe(1);
      expect(r.output).toContain("REFUSED  npm: 11.20.0 can't move a tag");
      expect(fx.newWrites()).toEqual([]);
    } finally {
      await fx.registry.close();
    }
  }, 60_000);
});

describe("promote: the registry changes between the jobs", () => {
  it("stops when next no longer names the version", async () => {
    const fx = await fixture({
      versions: ["0.1.0", "0.2.0", "0.3.0"],
      latest: "0.1.0",
      next: "0.2.0",
    });
    const ring = await ringServer(RING_OK);
    try {
      const call: Call = {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: NOTE,
      };
      const checked = await script("check", call);
      expect(checked.code, checked.output).toBe(0);
      await fx.setTag("next", "0.3.0"); // a release lands on next
      const moved = await script("move", { ...call, expectedLatest: checked.outputs.from });
      expect(moved.code, moved.output).toBe(1);
      refused(moved, "is-on-next");
      expect(moved.output).toContain(
        "The registry changed since the checks ran. Nothing was moved.",
      );
      expect(fx.registry.distTags(ADR)?.latest).toBe("0.1.0");
      expect(fx.newWrites()).toEqual(["PUT /-/package/@nikovirtala/adr/dist-tags/next"]);
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("stops when someone else moved latest", async () => {
    const fx = await fixture({
      versions: ["0.1.0", "0.1.5", "0.2.0"],
      latest: "0.1.0",
      next: "0.2.0",
    });
    const ring = await ringServer(RING_OK);
    try {
      const call: Call = {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: NOTE,
      };
      const checked = await script("check", call);
      expect(checked.code, checked.output).toBe(0);
      await fx.setTag("latest", "0.1.5");
      const moved = await script("move", { ...call, expectedLatest: checked.outputs.from });
      expect(moved.code, moved.output).toBe(1);
      refused(moved, "registry-unchanged");
      expect(moved.output).toContain("latest named 0.1.0 when the checks ran and names 0.1.5 now");
      expect(fx.registry.distTags(ADR)?.latest).toBe("0.1.5");
      expect(fx.newWrites()).toEqual(["PUT /-/package/@nikovirtala/adr/dist-tags/latest"]);
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);
});

describe("promote: latest doesn't show the version", () => {
  /**
   * The registry behind a proxy that rewrites `latest` to 0.1.0 in the package's dist-tags (or in
   * its packument) while `stale()` says so: a cache that is behind the write. Writes go through.
   */
  async function proxy(
    registry: LocalRegistry,
    name: string,
    stale: (reads: number) => boolean,
    where: "dist-tags" | "packument" = "dist-tags",
  ) {
    const state = { reads: 0 };
    const target = where === "packument" ? `/${name}` : `/-/package/${name}/dist-tags`;
    const server = await proxyServer(registry, {
      rewrite: (path, doc) => {
        if (path !== target) return;
        state.reads++;
        if (!stale(state.reads)) return;
        const tags = (where === "packument" ? doc["dist-tags"] : doc) as Record<string, string>;
        tags.latest = "0.1.0";
      },
    });
    return { state, ...server };
  }

  it("fails, and says so, when the registry never shows it within the limit", async () => {
    const fx = await fixture(PROMOTABLE);
    const stale = await proxy(fx.registry, ADR, () => true);
    try {
      const r = await script("move", {
        version: "0.2.0",
        registry: stale.url,
        expectedLatest: "0.1.0",
        env: { PROMOTE_VERIFY_LIMIT_MS: "400", PROMOTE_VERIFY_INTERVAL_MS: "20" },
      });
      expect(r.code, r.output).toBe(1);
      expect(r.output).toContain("FAILED   latest still names 0.1.0");
      expect(r.output).toContain("after the move");
      expect(r.outputs.moved).toBeUndefined();
      // npm's write went through; the proxy is what held the old value.
      expect(fx.registry.distTags(ADR)?.latest).toBe("0.2.0");
    } finally {
      await stale.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("reads the dist-tags after the move, never the packument, which a cache may hold", async () => {
    const fx = await fixture(PROMOTABLE);
    // The packument says latest is 0.1.0 for as long as the test runs, as a cache that is behind
    // the write does. The dist-tags are current.
    const cached = await proxy(fx.registry, ADR, () => true, "packument");
    try {
      const r = await script("move", {
        version: "0.2.0",
        registry: cached.url,
        expectedLatest: "0.1.0",
        env: { PROMOTE_VERIFY_LIMIT_MS: "2000", PROMOTE_VERIFY_INTERVAL_MS: "20" },
      });
      expect(r.code, r.output).toBe(0);
      expect(r.outputs.moved).toBe("true");
      // One read of the packument, before the move, for the versions; none after the write.
      expect(cached.state.reads).toBe(1);
      const afterWrite = fx
        .newRequests()
        .slice(fx.newRequests().findIndex((p) => p.endsWith("/dist-tags/latest")) + 1);
      expect(afterWrite.length).toBeGreaterThan(0);
      expect(afterWrite.every((p) => p === `/-/package/${ADR}/dist-tags`)).toBe(true);
    } finally {
      await cached.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("waits until the registry shows it, within the limit", async () => {
    const fx = await fixture(PROMOTABLE);
    // The reads before the move and the first two after it still show the old latest.
    const lagging = await proxy(fx.registry, ADR, (reads) => reads <= 3);
    try {
      const r = await script("move", {
        version: "0.2.0",
        registry: lagging.url,
        expectedLatest: "0.1.0",
      });
      expect(r.code, r.output).toBe(0);
      expect(lagging.state.reads).toBeGreaterThan(3);
      expect(r.outputs.moved).toBe("true");
    } finally {
      await lagging.close();
      await fx.registry.close();
    }
  }, 60_000);
});

describe("promote: a rerun of the move job after the registry was slow", () => {
  it("reports the move of the failed attempt, with the outputs and the way back", async () => {
    const fx = await fixture(PROMOTABLE);
    // The registry's dist-tags answer with the old latest for the whole first attempt.
    const slow = await proxyServer(fx.registry, {
      rewrite: (path, doc) => {
        if (path === `/-/package/${ADR}/dist-tags`) doc.latest = "0.1.0";
      },
    });
    try {
      const call: Call = { version: "0.2.0", registry: slow.url, expectedLatest: "0.1.0" };
      const first = await script("move", {
        ...call,
        env: { PROMOTE_VERIFY_LIMIT_MS: "300", PROMOTE_VERIFY_INTERVAL_MS: "20" },
      });
      expect(first.code, first.output).toBe(1);
      expect(first.output).toContain("FAILED   latest still names 0.1.0");
      expect(first.output).toContain("re-run the failed job");
      expect(first.outputs.moved).toBeUndefined();
      expect(fx.newWrites()).toEqual([`PUT /-/package/${ADR}/dist-tags/latest`]);

      // The rerun (the second attempt of the run), with the same inputs and the same
      // EXPECTED_LATEST, now that the registry shows it.
      const rerun = await script("move", {
        ...call,
        registry: fx.registry.url,
        env: { GITHUB_RUN_ATTEMPT: "2" },
      });
      expect(rerun.code, rerun.output).toBe(0);
      expect(rerun.outputs).toEqual({ moved: "true", package: "adr", from: "0.1.0", to: "0.2.0" });
      expect(rerun.output).toContain(
        "this run moved it, or someone else did since its first attempt (this is attempt 2)",
      );
      expect(rerun.output).not.toContain("an earlier attempt of this run moved it");
      expect(rerun.summary).toContain("Moved latest of @nikovirtala/adr from 0.1.0 to 0.2.0");
      expect(rerun.summary).toContain("-f version=0.1.0 -f direction=move-back");
      expect(fx.newWrites(), "the rerun writes nothing").toHaveLength(1);
    } finally {
      await slow.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("says that someone else moved it, and reports no move, in a first attempt", async () => {
    // The checks saw latest on 0.1.0; before the approval someone moved it to 0.2.0 themselves.
    for (const attempt of [undefined, "1", "", "0", "x"]) {
      const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.2.0", next: "0.2.0" });
      try {
        const r = await script("move", {
          version: "0.2.0",
          registry: fx.registry.url,
          expectedLatest: "0.1.0",
          env: attempt === undefined ? {} : { GITHUB_RUN_ATTEMPT: attempt },
        });
        const why = `attempt ${attempt}: ${r.output}`;
        expect(r.code, why).toBe(0);
        expect(r.outputs, why).toEqual({ moved: "false" });
        expect(r.output, why).toContain("latest already names 0.2.0, and named 0.1.0");
        expect(r.output, why).toContain("This run didn't move it");
        expect(r.output, why).toContain("moved=false");
        expect(r.output, why).not.toContain("earlier attempt");
        expect(r.summary, why).not.toContain("Moved latest of");
        expect(fx.newWrites()).toEqual([]);
      } finally {
        await fx.registry.close();
      }
    }
  }, 120_000);

  it("says it can't tell who moved it only in a second or later attempt", async () => {
    for (const attempt of ["2", "3"]) {
      const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.2.0", next: "0.2.0" });
      try {
        const r = await script("move", {
          version: "0.2.0",
          registry: fx.registry.url,
          expectedLatest: "0.1.0",
          env: { GITHUB_RUN_ATTEMPT: attempt },
        });
        expect(r.code, r.output).toBe(0);
        expect(r.outputs).toEqual({ moved: "true", package: "adr", from: "0.1.0", to: "0.2.0" });
        expect(r.output).toContain(
          `this run moved it, or someone else did since its first attempt (this is attempt ${attempt})`,
        );
      } finally {
        await fx.registry.close();
      }
    }
  }, 120_000);

  it("reports a move back the same way in a second attempt, and says to deprecate the bad version", async () => {
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.1.0", next: "0.2.0" });
    try {
      const r = await script("move", {
        version: "0.1.0",
        direction: "move-back",
        registry: fx.registry.url,
        expectedLatest: "0.2.0",
        env: { GITHUB_RUN_ATTEMPT: "2" },
      });
      expect(r.code, r.output).toBe(0);
      expect(r.outputs).toEqual({ moved: "true", package: "adr", from: "0.2.0", to: "0.1.0" });
      expect(r.summary).toContain(`npm deprecate ${ADR}@0.2.0 "REASON"`);
      expect(fx.newWrites()).toEqual([]);
    } finally {
      await fx.registry.close();
    }
  }, 60_000);

  it("says to deprecate the bad version after a move back that it makes", async () => {
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.2.0", next: "0.2.0" });
    try {
      const r = await workflowRun({
        version: "0.1.0",
        direction: "move-back",
        registry: fx.registry.url,
      });
      expect(r.move?.code, r.move?.output).toBe(0);
      expect(r.move?.summary).toContain(`npm deprecate ${ADR}@0.2.0 "REASON"`);
      expect(r.move?.summary).toContain("so that no promotion takes it again");
    } finally {
      await fx.registry.close();
    }
  }, 60_000);
});

describe("promote: signing in to npm with OIDC", () => {
  /**
   * What GitHub and npm do for a job with `id-token: write`: GitHub hands out an ID token at
   * ACTIONS_ID_TOKEN_REQUEST_URL, npm exchanges it for a token for the package (`exchange` says
   * whether it does), and the registry accepts a write with that token only.
   */
  async function oidcStandIn(registry: LocalRegistry, exchange: boolean) {
    const seen = {
      writeAuth: [] as (string | undefined)[],
      exchangeAuth: [] as (string | undefined)[],
    };
    const server = await proxyServer(registry, {
      intercept: (req) => {
        const url = req.url ?? "";
        if (url.startsWith("/_id-token")) {
          return req.headers.authorization === "Bearer request-token"
            ? { status: 200, body: JSON.stringify({ value: "id-token" }) }
            : { status: 401, body: "{}" };
        }
        if (url.startsWith("/-/npm/v1/oidc/token/exchange/package/")) {
          seen.exchangeAuth.push(req.headers.authorization);
          return exchange && req.headers.authorization === "Bearer id-token"
            ? { status: 200, body: JSON.stringify({ token: "exchanged-token" }) }
            : {
                status: 401,
                body: JSON.stringify({ message: "no trusted publisher matches this workflow" }),
              };
        }
        if (req.method === "PUT") {
          seen.writeAuth.push(req.headers.authorization);
          if (req.headers.authorization !== "Bearer exchanged-token") {
            return { status: 401, body: JSON.stringify({ error: "unauthorized" }) };
          }
        }
        return undefined;
      },
    });
    const env = (url: string) => ({
      GITHUB_ACTIONS: "true",
      ACTIONS_ID_TOKEN_REQUEST_URL: `${url}/_id-token?api-version=2.0`,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
    });
    return { ...server, seen, env: env(server.url) };
  }

  it("writes with the token that npm's exchange gave, and not with a stored one", async () => {
    const fx = await fixture(PROMOTABLE);
    const oidc = await oidcStandIn(fx.registry, true);
    try {
      // The .npmrc of the run holds a token too (`test`); the stand-in refuses a write with it.
      const r = await script("move", {
        version: "0.2.0",
        registry: oidc.url,
        expectedLatest: "0.1.0",
        env: oidc.env,
      });
      expect(r.code, r.output).toBe(0);
      expect(oidc.seen.exchangeAuth).toContain("Bearer id-token");
      expect(oidc.seen.writeAuth).toEqual(["Bearer exchanged-token"]);
      expect(fx.registry.distTags(ADR)?.latest).toBe("0.2.0");
      expect(r.outputs.moved).toBe("true");
    } finally {
      await oidc.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("says why when the exchange fails, and what to check, with no write", async () => {
    const fx = await fixture(PROMOTABLE);
    const oidc = await oidcStandIn(fx.registry, false);
    try {
      const r = await script("move", {
        version: "0.2.0",
        registry: oidc.url,
        expectedLatest: "0.1.0",
        env: oidc.env,
      });
      expect(r.code, r.output).toBe(1);
      expect(r.output).toContain("REFUSED  move: npm exited with");
      // npm names the reason only at the verbose level.
      expect(r.output).toContain(
        "npm: npm verbose oidc Failed token exchange request with body message: no trusted publisher matches this workflow",
      );
      expect(r.output).toContain("environment promote");
      expect(r.output).toContain('"Allow npm dist-tag" on');
      expect(r.output).not.toContain("FAILED   latest still names");
      expect(r.outputs.moved).toBeUndefined();
      expect(fx.newWrites()).toEqual([]);
    } finally {
      await oidc.close();
      await fx.registry.close();
    }
  }, 60_000);
});

describe("promote: text from outside", () => {
  it("clean() leaves no control character, and no backtick, in any text", () => {
    for (let code = 0; code < 32; code++) {
      const text = promote.clean(`a${String.fromCharCode(code)}b`);
      expect(text, `code ${code}`).not.toMatch(/\p{Cc}/u);
    }
    expect(promote.clean("a\u007fb\u2028c\u2029d")).toBe("a b c d");
    expect(promote.clean("x\n::error::boom\r\n")).toBe("x ::error::boom");
    expect(promote.clean("`code`")).toBe("'code'");
    expect(promote.clean("x".repeat(500), 10)).toBe(`${"x".repeat(10)}…`);
  });

  it("logLine() makes one line of any text, and escapes HTML in the summary", () => {
    for (let code = 0; code < 32; code++) {
      const { log, summary } = promote.logLine(`a${String.fromCharCode(code)}::b`);
      expect(log, `code ${code}`).not.toMatch(/\p{Cc}/u);
      expect(summary, `code ${code}`).not.toMatch(/\p{Cc}/u);
    }
    expect(promote.logLine("x\n::error::y")).toEqual({
      log: "x ::error::y",
      summary: "x ::error::y",
    });
    expect(promote.logLine("<b>&</b>").summary).toBe("&lt;b&gt;&amp;&lt;/b&gt;");
    expect(promote.logLine("<b>&</b>").log).toBe("<b>&</b>");
  });

  it("can't put a workflow command, or HTML, in the log or the summary from the ring's files", async () => {
    const fx = await fixture(PROMOTABLE);
    const evil = "adr\n::error::injected\n<img src=x onerror=alert(1)>";
    const ring = await ringServer({
      ".mcp.json": `${JSON.stringify({ mcpServers: { [evil]: { command: "npx", args: ["-y", `${ADR}@0.12.0`] } } })}\n`,
    });
    try {
      const r = await script("check", {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: NOTE,
      });
      expect(r.code).toBe(1);
      expect(r.output).toContain("injected");
      for (const line of r.output.split("\n")) expect(line.startsWith("::"), line).toBe(false);
      for (const line of r.summary.split("\n")) expect(line.startsWith("::"), line).toBe(false);
      expect(r.summary).not.toContain("<img");
      expect(r.summary).toContain("&lt;img");
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("can't put a workflow command in the log from the ring note", async () => {
    const fx = await fixture(PROMOTABLE);
    const ring = await ringServer(RING_OK);
    try {
      const r = await script("check", {
        version: "0.2.0",
        registry: fx.registry.url,
        ring: ring.url,
        note: "fine\n::set-output name=x::y",
      });
      expect(r.code).toBe(1);
      expect(r.output).toContain("the ring note must be one line");
      for (const line of r.output.split("\n")) expect(line.startsWith("::"), line).toBe(false);
    } finally {
      await ring.close();
      await fx.registry.close();
    }
  }, 60_000);
});

describe("promote: what the registry says", () => {
  it("gives up on a registry that doesn't answer, within the timeout", async () => {
    const hung = createServer(() => {
      // Never answers.
    });
    await new Promise<void>((resolve) => hung.listen(0, "127.0.0.1", resolve));
    try {
      const url = `http://127.0.0.1:${(hung.address() as AddressInfo).port}`;
      const started = Date.now();
      const r = await script("check", {
        version: "0.2.0",
        registry: url,
        note: NOTE,
        env: { PROMOTE_HTTP_TIMEOUT_MS: "300" },
      });
      expect(r.code, r.output).toBe(1);
      expect(r.output).toContain(
        "REFUSED  registry: couldn't read @nikovirtala/adr: no answer within 300 ms",
      );
      expect(Date.now() - started).toBeLessThan(20_000);
    } finally {
      hung.closeAllConnections();
      await new Promise<void>((resolve) => hung.close(() => resolve()));
    }
  }, 60_000);

  it("refuses a dist-tag that isn't an exact version", async () => {
    const fx = await fixture(PROMOTABLE);
    const odd = await proxyServer(fx.registry, {
      rewrite: (path, doc) => {
        if (path === `/-/package/${ADR}/dist-tags`) doc.next = "x\n::error::y";
      },
    });
    try {
      const r = await script("check", { version: "0.2.0", registry: odd.url, note: NOTE });
      expect(r.code).toBe(1);
      expect(r.output).toContain("isn't an exact version");
      for (const line of r.output.split("\n")) expect(line.startsWith("::"), line).toBe(false);
    } finally {
      await odd.close();
      await fx.registry.close();
    }
  }, 60_000);

  it("asks for a fresh packument, and not for a cached one", async () => {
    const asked: { url: string; cache: string | null }[] = [];
    const stub = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      asked.push({ url: String(url), cache: headers.get("cache-control") });
      return String(url).endsWith("/dist-tags")
        ? Response.json({ latest: "0.1.0" })
        : Response.json({ versions: { "0.1.0": {} } });
    }) as typeof fetch;
    const r = await promote.readRegistry("https://registry.example", ADR, stub);
    expect(r.exists).toBe(true);
    expect(asked.map((a) => a.url)).toEqual([
      "https://registry.example/-/package/@nikovirtala%2fadr/dist-tags",
      "https://registry.example/@nikovirtala%2fadr",
    ]);
    // Both requests, the packument's in particular, ask every cache for a fresh copy.
    expect(asked.map((a) => a.cache)).toEqual(["no-cache", "no-cache"]);
  });

  describe("a package that npm doesn't have, which the real registry answers 401 for", () => {
    /** The registry's dist-tags endpoint answers `status` for `name`, as npmjs.org does for a missing package. */
    const refusingDistTags = (registry: LocalRegistry, status: number) =>
      proxyServer(registry, {
        intercept: (req) =>
          (req.url ?? "").includes("/dist-tags")
            ? { status, body: JSON.stringify({ error: "denied" }) }
            : undefined,
      });

    it.each([401, 403])(
      "asks the packument on a %i, and says the package isn't there",
      async (status) => {
        const registry = await localRegistry([]);
        const denying = await refusingDistTags(registry, status);
        try {
          expect(await promote.readTags(denying.url, ADR)).toEqual({ exists: false, tags: {} });
          const r = await script("check", { version: "0.2.0", registry: denying.url, note: NOTE });
          expect(r.code, r.output).toBe(1);
          refused(r, "version-exists");
          expect(r.output).toContain("@nikovirtala/adr isn't on the registry");
          expect(r.output).not.toContain("couldn't read");
          expect(registry.requests).toContain(`/${ADR}`);
          expect(registry.writes).toEqual([]);
          const moved = await script("move", {
            version: "0.2.0",
            registry: denying.url,
            expectedLatest: "",
          });
          expect(moved.code, moved.output).toBe(1);
          refused(moved, "version-exists");
        } finally {
          await denying.close();
          await registry.close();
        }
      },
      60_000,
    );

    it("refuses, and says which answer it was, when the package is there and the dist-tags are refused", async () => {
      const fx = await fixture(PROMOTABLE);
      const denying = await refusingDistTags(fx.registry, 401);
      try {
        await expect(promote.readTags(denying.url, ADR)).rejects.toThrow(
          "answered 401 for the dist-tags of @nikovirtala/adr, which it has",
        );
        const r = await script("check", { version: "0.2.0", registry: denying.url, note: NOTE });
        expect(r.code, r.output).toBe(1);
        expect(r.output).toContain("REFUSED  registry: couldn't read @nikovirtala/adr");
        expect(r.output).toContain("401");
      } finally {
        await denying.close();
        await fx.registry.close();
      }
    }, 60_000);

    it("still reads a 404 of the dist-tags as a package that isn't there, with no second request", async () => {
      const registry = await localRegistry([]);
      try {
        expect(await promote.readTags(registry.url, ADR)).toEqual({ exists: false, tags: {} });
        expect(registry.requests).toEqual([`/-/package/${ADR}/dist-tags`]);
      } finally {
        await registry.close();
      }
    });
  });

  it("reads latest from the dist-tags and not from a cached packument", async () => {
    // latest is 0.2.0 (just promoted), and the packument that a cache serves still says 0.1.0.
    const fx = await fixture({ versions: ["0.1.0", "0.2.0"], latest: "0.2.0", next: "0.2.0" });
    const cached = await proxyServer(fx.registry, {
      rewrite: (path, doc) => {
        if (path === `/${ADR}`) (doc["dist-tags"] as Record<string, string>).latest = "0.1.0";
      },
    });
    try {
      const r = await workflowRun({
        version: "0.1.0",
        direction: "move-back",
        registry: cached.url,
      });
      expect(r.check.outputs.noop, "not a no-op on the cache's word").toBe("false");
      expect(r.move?.code, r.move?.output).toBe(0);
      expect(fx.registry.distTags(ADR)?.latest).toBe("0.1.0");
    } finally {
      await cached.close();
      await fx.registry.close();
    }
  }, 60_000);
});

describe("scripts/promote.mjs helpers", () => {
  it("orders versions as semver does", () => {
    const order = [
      "0.0.0",
      "0.1.0-alpha",
      "0.1.0-alpha.1",
      "0.1.0-alpha.beta",
      "0.1.0-beta.2",
      "0.1.0-beta.11",
      "0.1.0-rc.1",
      "0.1.0",
      "0.1.1",
      "0.2.0",
      "0.10.0",
      "1.0.0",
    ];
    for (const [i, a] of order.entries()) {
      for (const [j, b] of order.entries()) {
        expect(Math.sign(promote.compareVersions(a, b)), `${a} vs ${b}`).toBe(Math.sign(i - j));
      }
    }
    expect(() => promote.compareVersions("1.0", "1.0.0")).toThrow();
  });

  it("accepts exact versions only", () => {
    for (const v of ["0.0.0", "1.2.3", "10.20.30", "1.0.0-rc.1", "1.0.0-0"]) {
      expect(promote.parseVersion(v), v).toBeDefined();
    }
    for (const v of [
      "",
      "1",
      "1.2",
      "v1.2.3",
      "01.2.3",
      "1.2.3+build",
      "1.2.3-",
      "1.2.3 ",
      "^1.2.3",
      "next",
      "1.2.3\n",
    ]) {
      expect(promote.parseVersion(v), JSON.stringify(v)).toBeUndefined();
    }
  });

  it("reads the MCP entries that run a package", () => {
    const config = (args: string[], extra = {}) =>
      JSON.stringify({ mcpServers: { a: { args, ...extra } } });
    expect(promote.ringConfigEntries("adr", config(["-y", `${ADR}@next`, "mcp"]))).toEqual({
      entries: ["a"],
      problems: [],
    });
    expect(promote.ringConfigEntries("adr", config(["-y", `${ADR}@0.12.0`])).problems).toEqual([
      `entry "a" runs ${ADR}@0.12.0`,
    ]);
    expect(promote.ringConfigEntries("adr", config(["-y", ADR])).problems).toHaveLength(1);
    expect(promote.ringConfigEntries("adr", config(["-y", `${ADR}-other@next`]))).toEqual({
      entries: [],
      problems: [],
    });
    expect(
      promote.ringConfigEntries("adr", config(["-y", `${ADR}@next`], { disabled: true })).problems,
    ).toHaveLength(1);
    expect(promote.ringConfigEntries("adr", "{}")).toEqual({ entries: [], problems: [] });
    expect(() => promote.ringConfigEntries("adr", "[")).toThrow();
    expect(() => promote.ringConfigEntries("adr", '{"mcpServers":3}')).toThrow();
  });

  describe("recognises every form that names the package", () => {
    const next = `${ADR}@next`;
    const forms: [string, (spec: string) => Record<string, unknown>][] = [
      ["an argument", (spec) => ({ command: "npx", args: ["-y", spec, "mcp"] })],
      [
        "--package=<spec>",
        (spec) => ({ command: "npx", args: [`--package=${spec}`, "adr", "mcp"] }),
      ],
      ["--package <spec>", (spec) => ({ command: "npx", args: ["--package", spec, "adr"] })],
      ["-p <spec>", (spec) => ({ command: "npx", args: ["-p", spec, "adr", "mcp"] })],
      ["a command line in command", (spec) => ({ command: `npx -y ${spec} mcp` })],
      [
        "a command line in one argument",
        (spec) => ({ command: "sh", args: ["-c", `npx -y ${spec} mcp`] }),
      ],
      ["args as one string", (spec) => ({ command: "npx", args: `-y ${spec} mcp` })],
      ["a quoted spec", (spec) => ({ command: "sh", args: ["-c", `npx -y "${spec}" mcp`] })],
    ];
    const entries = (server: unknown) =>
      promote.ringConfigEntries("adr", JSON.stringify({ mcpServers: { x: server } }));

    it.each(forms)("%s: @next is fine", (_n, make) => {
      expect(entries(make(next))).toEqual({ entries: ["x"], problems: [] });
    });
    it.each(forms)("%s: another version is a problem", (_n, make) => {
      expect(entries(make(`${ADR}@0.12.0`))).toEqual({
        entries: ["x"],
        problems: [`entry "x" runs ${ADR}@0.12.0`],
      });
      expect(entries(make(ADR)).problems).toEqual([`entry "x" runs ${ADR}`]);
    });
    it.each(forms)("%s: a tag that only starts with next is not next", (_n, make) => {
      for (const tag of ["next-foo", "nextish", "next.1", "latest"]) {
        expect(entries(make(`${ADR}@${tag}`)).problems, tag).toEqual([
          `entry "x" runs ${ADR}@${tag}`,
        ]);
      }
    });
    it("counts two specs in one entry, and says each that isn't next", () => {
      const both = entries({ command: "sh", args: ["-c", `npx ${next} && npx ${ADR}@0.12.0`] });
      expect(both.problems).toEqual([`entry "x" runs ${ADR}@0.12.0`]);
    });
    it("doesn't take another package, or the name somewhere that doesn't run it", () => {
      for (const server of [
        { command: "npx", args: ["-y", `${ADR}-extra@next`] },
        { command: "npx", args: ["-y", "@nikovirtala/adrx@0.1.0"] },
        { command: "npx", args: ["-y", "@nikovirtala/issues@0.12.0"], env: { NOTE: ADR } },
        { command: "node", args: ["./server.js"] },
        null,
      ]) {
        expect(entries(server)).toEqual({ entries: [], problems: [] });
      }
    });
    it("refuses an entry that names the package and can't be read", () => {
      expect(entries(`npx -y ${ADR}@next`).problems).toHaveLength(1);
      expect(entries({ command: "npx", args: { a: `${ADR}@next` } }).problems).toHaveLength(1);
      expect(entries([ADR]).problems).toHaveLength(1);
    });
    it("reads a disabled entry as not running", () => {
      expect(entries({ ...forms[0]?.[1](next), disabled: true }).problems).toEqual([
        'entry "x" is disabled',
      ]);
    });
  });

  it("is a list of checks that each answer yes or no with a reason", async () => {
    const extra = {
      id: "extra",
      applies: () => true,
      run: async () => ({ ok: false as const, reason: "no" }),
    };
    const boom = {
      id: "boom",
      applies: () => true,
      run: async () => {
        throw new Error("unreachable");
      },
    };
    const skipped = {
      id: "skipped",
      applies: () => false,
      run: async () => ({ ok: true as const }),
    };
    const results = await promote.runChecks([extra, boom, skipped], {});
    expect(results).toEqual([
      { id: "extra", ok: false, reason: "no" },
      { id: "boom", ok: false, reason: "couldn't get the answer, so this refuses: unreachable" },
    ]);
  });

  it("keeps the packages of the table in step with the workspace", () => {
    // adr and issues are promoted from npm only: their 0.12.0 is published, and their code is in
    // packages/ark since ark-package/3.2 and 3.3, so they have no manifest of their own.
    const names = ["deployment"];
    expect(Object.keys(promote.PACKAGES).sort()).toEqual([...names, "adr", "ark", "issues"].sort());
    expect(
      Object.entries(promote.PACKAGES)
        .filter(([, p]) => p.ring)
        .map(([n]) => n)
        .sort(),
    ).toEqual(["adr", "ark", "issues"]);
    for (const n of names) {
      const manifest = JSON.parse(
        readFileSync(new URL(`packages/${n}/package.json`, ROOT), "utf8"),
      ) as { name: string; private?: boolean };
      expect(manifest.name).toBe(`${promote.SCOPE}/${n}`);
      expect(manifest.private).toBeUndefined();
    }
    const ark = JSON.parse(readFileSync(new URL("packages/ark/package.json", ROOT), "utf8")) as {
      name: string;
      private?: boolean;
    };
    expect(ark).toMatchObject({ name: `${promote.SCOPE}/ark`, private: true });
  });
});

describe("factory.toml", () => {
  it("holds the ring and the days between reading and writing, and nothing else", () => {
    expect(promote.parseFactory(FACTORY)).toEqual({
      ring: "nikovirtala/kiro-remote",
      event_form_write_after_days: 7,
    });
    // A comment names each decision.
    expect(FACTORY).toMatch(/ADR-0031[^\n]*\n(?:#[^\n]*\n)*ring = /);
    expect(FACTORY).toMatch(/ADR-0030[^\n]*\n(?:#[^\n]*\n)*event_form_write_after_days = /);
    expect(FACTORY).toContain("Nothing reads this yet");
  });

  it("refuses a line it doesn't read", () => {
    expect(() => promote.parseFactory("[table]\n")).toThrow(/line 1/);
    expect(() => promote.parseFactory('a = ["x"]\n')).toThrow(/line 1/);
    expect(() => promote.parseFactory("a = 1\na = 2\n")).toThrow(/repeats a/);
    expect(promote.parseFactory('# c\na = "x" # d\n\nb = 3\n')).toEqual({ a: "x", b: 3 });
  });
});

describe(".github/workflows/promote.yml", () => {
  interface Step {
    if?: string;
    uses?: string;
    run?: string;
    env?: Record<string, string>;
    with?: Record<string, unknown>;
  }
  interface Job {
    if?: string;
    needs?: string;
    environment?: string;
    "timeout-minutes"?: number;
    permissions?: Record<string, string>;
    steps: Step[];
    outputs?: Record<string, string>;
  }
  interface Workflow {
    on: Record<string, unknown>;
    permissions?: Record<string, string>;
    concurrency?: { group?: string; "cancel-in-progress"?: boolean };
    jobs: Record<string, Job>;
  }
  const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
  const text = read(".github/workflows/promote.yml");
  const workflow = parse(text) as Workflow;
  const SCRIPTS = { "scripts/promote.mjs": read("scripts/promote.mjs") };
  const expr = (e: string) => ["$", "{{ ", e, " }}"].join("");

  /** What the workflow may ask for: the permissions of each job, and nothing else. */
  const PERMISSIONS: Record<string, Record<string, string>> = {
    check: { contents: "read" },
    move: { contents: "read", "id-token": "write" },
    "refuse-branch": {},
  };

  /** Everything in `doc` and `scripts` that could run a release, or isn't what this task allows. */
  function problems(doc: Workflow, scripts: Record<string, string>): string[] {
    const found: string[] = [];
    if (Object.keys(doc.on).join() !== "workflow_dispatch") {
      found.push(`triggers: ${Object.keys(doc.on).join(", ")} (workflow_dispatch only)`);
    }
    if (JSON.stringify(doc.permissions) !== "{}")
      found.push("the workflow's own permissions aren't {}");
    if (Object.keys(doc.jobs).sort().join() !== "check,move,refuse-branch") {
      found.push(`jobs: ${Object.keys(doc.jobs).join(", ")} (check, move and refuse-branch)`);
    }
    for (const [name, job] of Object.entries(doc.jobs)) {
      const allowed = PERMISSIONS[name];
      if (
        allowed === undefined ||
        JSON.stringify(sorted(job.permissions)) !== JSON.stringify(sorted(allowed))
      ) {
        found.push(`job ${name} has permissions ${JSON.stringify(job.permissions)}`);
      }
      if (job.permissions?.["id-token"] === "write" && job.environment !== "promote") {
        found.push(
          `job ${name} can ask npm for a token and doesn't run in the environment promote`,
        );
      }
      for (const step of job.steps) {
        const uses = step.uses?.split("@")[0];
        if (
          uses !== undefined &&
          !["actions/checkout", "pnpm/action-setup", "actions/setup-node"].includes(uses)
        ) {
          found.push(`job ${name} uses ${uses}`);
        }
        const body = step.run ?? "";
        if (/\b(publish|stage|changesets?|yarn|npx|bunx?)\b/i.test(body)) {
          found.push(`job ${name} runs ${JSON.stringify(body)}, which could release`);
        }
        if (/\b(?:npm|pnpm|corepack)\s+(?:exec|x|dlx|run|run-script|stage)\b/.test(body)) {
          found.push(`job ${name} runs a package script or binary: ${JSON.stringify(body)}`);
        }
        if (
          /\bpnpm\s+(?!install --frozen-lockfile$|build$)/.test(body) ||
          /\bnpm\s+(?!install --global npm@\d)/.test(body)
        ) {
          found.push(
            `job ${name} runs a package manager command that isn't allowed: ${JSON.stringify(body)}`,
          );
        }
        if (body.includes("${{"))
          found.push(`job ${name} puts an expression in a run: ${JSON.stringify(body)}`);
      }
    }
    for (const [file, source] of Object.entries(scripts)) {
      const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      if (/\b(publish|stage|changesets?|yarn|pnpm|npx|bunx?)\b/i.test(code)) {
        found.push(`${file} names a command that could release`);
      }
      if (
        /\b(eval|Function)\s*\(|shell\s*:\s*true|\bimport\s*\(|\brequire\s*\(|\bexecSync\b|\bexecFile\b|(?<![\w.])exec\s*\(|\bfork\s*\(|process\.binding/.test(
          code,
        )
      ) {
        found.push(`${file} runs code it can't be read for`);
      }
      for (const m of code.matchAll(/\b(spawnSync|spawn)\(\s*([^,)]+)/g)) {
        // The one other program is the `issues` that the install links, which lists open issues
        // in a promotion (the check job, which has no token).
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text of the call that is allowed
        const issues = "`${cwd}/node_modules/.bin/issues`";
        if (!["process.execPath", '"npm"', issues].includes((m[2] ?? "").trim()))
          found.push(`${file} spawns ${m[2]}`);
      }
      for (const m of code.matchAll(/\bnpm\(\s*\[([^\]]*)\]/g)) {
        const args = m[1] ?? "";
        if (
          !/^"--version"$/.test(args.trim()) &&
          !/^"dist-tag", "add", `\$\{inputs\.name\}@\$\{inputs\.version\}`, "latest"$/.test(
            args.trim(),
          )
        ) {
          found.push(`${file} runs npm with ${args}`);
        }
      }
      for (const m of code.matchAll(/^import\s[^"']*["']([^"']+)["']/gm)) {
        if (!(m[1] ?? "").startsWith("node:"))
          found.push(`${file} imports ${m[1]}, which is not a node: module`);
      }
    }
    return found;
  }
  const sorted = (o: Record<string, string> | undefined) => Object.entries(o ?? {}).sort();

  it("runs on a person's dispatch only, with the permissions named, and releases nothing", () => {
    expect(problems(workflow, SCRIPTS)).toEqual([]);
  });

  describe("the guard, on workflows and scripts that break it", () => {
    /** What `problems` finds that the committed workflow and script don't already have. */
    const added = (doc: Workflow, scripts: Record<string, string>) =>
      problems(doc, scripts).filter((p) => !problems(workflow, SCRIPTS).includes(p));
    const withStep = (job: string, step: Step): Workflow => {
      const copy = structuredClone(workflow);
      copy.jobs[job]?.steps.push(step);
      return copy;
    };
    const releasing = [
      "npm publish",
      "npm stage publish",
      "pnpm publish -r",
      "pnpm -r publish",
      "yarn npm publish",
      "pnpm exec changeset publish",
      "npx changeset publish",
      "pnpm run release",
      "npm exec -- foo",
      "pnpm dlx foo",
      "node -e \"require('child_process').execSync('np'+'m publish')\"",
    ];
    it.each(releasing)("fails a step that runs %s, in either job", (command) => {
      for (const job of ["check", "move"]) {
        expect(added(withStep(job, { run: command }), SCRIPTS), `${job}: ${command}`).not.toEqual(
          [],
        );
      }
    });
    it("fails a step that uses the changesets action", () => {
      const w = withStep("move", {
        uses: "changesets/action/publish@8e7ff653316c02f4d48119ea3c54515d9625d65a",
      });
      expect(added(w, SCRIPTS)).toEqual(["job move uses changesets/action/publish"]);
    });
    it("fails an expression in a run", () => {
      expect(
        added(withStep("check", { run: `echo ${expr("inputs.version")}` }), SCRIPTS),
      ).toHaveLength(1);
    });
    it("fails more permissions, on either job", () => {
      for (const [job, extra] of [
        ["check", { "id-token": "write" }],
        ["check", { contents: "write" }],
        ["move", { contents: "write" }],
        ["move", { "pull-requests": "write" }],
      ] as const) {
        const w = structuredClone(workflow);
        const j = w.jobs[job];
        if (j) j.permissions = { ...j.permissions, ...extra };
        expect(added(w, SCRIPTS), `${job} ${JSON.stringify(extra)}`).not.toEqual([]);
      }
      const noPermissions = structuredClone(workflow);
      noPermissions.permissions = { contents: "write" };
      expect(added(noPermissions, SCRIPTS)).not.toEqual([]);
    });
    it("fails another trigger, and another job", () => {
      for (const on of [
        { workflow_dispatch: null, push: { branches: ["main"] } },
        { push: null },
        { workflow_dispatch: null, schedule: [] },
        { workflow_dispatch: null, workflow_call: null },
      ]) {
        expect(added({ ...workflow, on }, SCRIPTS), JSON.stringify(on)).not.toEqual([]);
      }
      const more = structuredClone(workflow);
      more.jobs.third = { steps: [], permissions: {} };
      expect(added(more, SCRIPTS)).not.toEqual([]);
    });
    const source = SCRIPTS["scripts/promote.mjs"];
    const NPM_ADD = ["`$", "{inputs.name}@$", '{inputs.version}`, "latest"'].join("");
    const mutations: [string, string, string][] = [
      ["npm runs another command", 'npm(["--version"], env)', 'npm(["stage", "publish"], env)'],
      ["npm moves another tag", NPM_ADD, NPM_ADD.replace('"latest"', '"next"')],
      ["npm runs publish", 'npm(["--version"], env)', 'npm(["publish"], env)'],
      [
        "a shell is spawned",
        "export const SCOPE",
        'spawnSync("sh", ["-c", "x"]);\nexport const SCOPE',
      ],
      [
        "it names pnpm publish",
        "export const SCOPE",
        'const p = "pnpm publish";\nexport const SCOPE',
      ],
      [
        "it imports a package",
        'import process from "node:process";',
        'import process from "node:process";\nimport semver from "semver";',
      ],
      [
        "it imports dynamically",
        'import process from "node:process";',
        'import process from "node:process";\nawait import("x");',
      ],
      [
        "it requires",
        "export const SCOPE",
        'const k = require("node:child_process");\nexport const SCOPE',
      ],
    ];
    it.each(mutations)("fails a script where %s", (_label, from, to) => {
      expect(source).toContain(from);
      const changed = source.replace(from, to);
      expect(added(workflow, { "scripts/promote.mjs": changed })).not.toEqual([]);
    });
  });

  it("moves the tag in a job of its own that installs nothing of the workspace", () => {
    const move = workflow.jobs.move;
    expect(move?.needs).toBe("check");
    const uses = move?.steps.map((s) => s.uses?.split("@")[0]).filter(Boolean);
    expect(uses).toEqual(["actions/checkout", "actions/setup-node"]);
    const runs = move?.steps.map((s) => s.run).filter(Boolean);
    expect(runs).toEqual([
      `npm install --global npm@${NPM_VERSION}`,
      "node scripts/promote.mjs move",
    ]);
    // Only the script comes from the checkout.
    expect(move?.steps[0]?.with?.["sparse-checkout"]).toBe("scripts/promote.mjs");
    expect(move?.steps[0]?.with?.["persist-credentials"]).toBe(false);
  });

  /** The steps of the check job that run when `direction` is `move-back`. */
  const stepsOf = (doc: Workflow, direction: string) =>
    (doc.jobs.check?.steps ?? []).filter(
      (step) =>
        step.if === undefined ||
        (step.if === "inputs.direction == 'promote'") === (direction === "promote"),
    );
  /** What a step of a move back must not do: install or build the workspace. */
  const buildsWorkspace = (step: Step) =>
    /^pnpm\b/.test(step.run ?? "") || (step.uses ?? "").startsWith("pnpm/action-setup@");
  const moveBackBuilds = (doc: Workflow) =>
    stepsOf(doc, "move-back")
      .filter(buildsWorkspace)
      .map((s) => s.run ?? s.uses);

  it("installs and builds the workspace for a promotion only, so a broken main can't block the way back", () => {
    expect(moveBackBuilds(workflow)).toEqual([]);
    // A promotion does: the issues CLI lists the open issues.
    expect(stepsOf(workflow, "promote").filter(buildsWorkspace)).toHaveLength(3);
    // The script of a move back still runs.
    expect(
      stepsOf(workflow, "move-back").some((s) => s.run === "node scripts/promote.mjs check"),
    ).toBe(true);
    // The guard sees a step that loses its condition.
    for (const [index, step] of (workflow.jobs.check?.steps ?? []).entries()) {
      if (!buildsWorkspace(step)) continue;
      const copy = structuredClone(workflow);
      delete copy.jobs.check?.steps[index]?.if;
      expect(moveBackBuilds(copy), `step ${index} without its condition`).not.toEqual([]);
    }
  });

  it("gives both jobs that do work a timeout, so a hung run can't hold the queue", () => {
    for (const name of ["check", "move", "refuse-branch"]) {
      const minutes = workflow.jobs[name]?.["timeout-minutes"];
      expect(typeof minutes, name).toBe("number");
      expect(minutes, name).toBeGreaterThan(0);
      expect(minutes, name).toBeLessThanOrEqual(15);
    }
  });

  it("runs the job that can ask npm for a token in the environment promote", () => {
    expect(workflow.jobs.move?.environment).toBe("promote");
    expect(workflow.jobs.move?.permissions?.["id-token"]).toBe("write");
    const bare = structuredClone(workflow);
    delete bare.jobs.move?.environment;
    expect(problems(bare, SCRIPTS)).toEqual([
      "job move can ask npm for a token and doesn't run in the environment promote",
    ]);
    const other = structuredClone(workflow);
    if (other.jobs.move) other.jobs.move.environment = "release";
    expect(problems(other, SCRIPTS)).toHaveLength(1);
    // No other job has an environment, so none waits for an approval it doesn't need.
    for (const name of ["check", "refuse-branch"])
      expect(workflow.jobs[name]?.environment).toBeUndefined();
  });

  it("fails a run on another branch with a sentence that says why", () => {
    const job = workflow.jobs["refuse-branch"];
    expect(job?.if).toBe(
      "github.repository == 'nikovirtala/ark' && github.ref != 'refs/heads/main'",
    );
    expect(job?.permissions).toEqual({});
    expect(job?.steps).toHaveLength(1);
    const step = job?.steps[0];
    expect(step?.env).toEqual({ REF: expr("github.ref") });
    expect(step?.run).toContain("moves latest from main only");
    expect(step?.run).toContain("exit 1");
    // The other jobs don't run there.
    expect(workflow.jobs.check?.if).toContain("github.ref == 'refs/heads/main'");
  });

  it("hands the token to the check step, which reads the ring's files with it", () => {
    const check = workflow.jobs.check?.steps.find((s) => s.run?.includes("promote.mjs"));
    expect(check?.env?.GITHUB_TOKEN).toBe(expr("github.token"));
  });

  it("gives only the move job the right to ask npm for a token", () => {
    for (const [name, job] of Object.entries(workflow.jobs)) {
      expect(job.permissions?.["id-token"] === "write", name).toBe(name === "move");
    }
  });

  it("moves the tag only when the checks found something to change", () => {
    expect(workflow.jobs.move?.if).toContain("needs.check.outputs.noop == 'false'");
    expect(workflow.jobs.check?.outputs).toEqual({
      noop: expr("steps.check.outputs.noop"),
      from: expr("steps.check.outputs.from"),
    });
    expect(
      workflow.jobs.move?.steps.find((s) => s.run?.includes("promote.mjs"))?.env?.EXPECTED_LATEST,
    ).toBe(expr("needs.check.outputs.from"));
  });

  it("says which package moved, from what, to what", () => {
    expect(Object.keys(workflow.jobs.move?.outputs ?? {})).toEqual([
      "moved",
      "package",
      "from",
      "to",
    ]);
    for (const key of ["moved", "package", "from", "to"]) {
      expect(workflow.jobs.move?.outputs?.[key]).toBe(expr(`steps.move.outputs.${key}`));
    }
  });

  it("runs on main in this repository only, one run at a time, never cancelled", () => {
    for (const job of Object.values(workflow.jobs)) {
      expect(job.if).toContain("github.repository == 'nikovirtala/ark'");
    }
    expect(workflow.jobs.move?.if).toContain("needs.check.outputs.noop == 'false'");
    expect(workflow.jobs.check?.if).toContain("github.ref == 'refs/heads/main'");
    expect(workflow.concurrency).toEqual({ group: "promote", "cancel-in-progress": false });
  });

  it("hands inputs to the scripts through env, as the same four on both jobs", () => {
    for (const job of Object.values(workflow.jobs)) {
      for (const step of job.steps) expect(step.run ?? "").not.toContain("${{");
    }
    const check = workflow.jobs.check?.steps.find((s) => s.run?.includes("promote.mjs"));
    expect(check?.env).toMatchObject({
      PACKAGE: expr("inputs.package"),
      VERSION: expr("inputs.version"),
      DIRECTION: expr("inputs.direction"),
      RING_NOTE: expr("inputs.ring_note"),
    });
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
  });

  it("offers the packages of the script, and its directions", () => {
    const inputs = (
      workflow.on.workflow_dispatch as {
        inputs: Record<string, { options?: string[]; type: string }>;
      }
    ).inputs;
    expect(Object.keys(inputs)).toEqual(["package", "version", "direction", "ring_note"]);
    expect(inputs.package?.options).toEqual(Object.keys(promote.PACKAGES));
    expect(inputs.direction?.options).toEqual(promote.DIRECTIONS);
    expect(promote.MIN_NPM).toBe("11.21.0");
  });

  it("pins its actions to the commits release.yml pins", () => {
    const release = read(".github/workflows/release.yml");
    for (const job of Object.values(workflow.jobs)) {
      for (const step of job.steps) {
        if (step.uses === undefined) continue;
        expect(step.uses, step.uses).toMatch(/@[0-9a-f]{40}$/);
        expect(release, step.uses).toContain(step.uses);
      }
    }
  });
});

describe("RELEASING.md", () => {
  it("gives gh commands that name the workflow's inputs and nothing else", () => {
    const doc = readFileSync(new URL("RELEASING.md", ROOT), "utf8");
    const workflow = parse(
      readFileSync(new URL(".github/workflows/promote.yml", ROOT), "utf8"),
    ) as {
      on: { workflow_dispatch: { inputs: Record<string, unknown> } };
    };
    const inputs = Object.keys(workflow.on.workflow_dispatch.inputs);
    const commands = [...doc.matchAll(/gh workflow run promote\.yml((?:[^\n]*\\\n)*[^\n]*)/g)];
    expect(commands.length).toBeGreaterThanOrEqual(2);
    for (const [command] of commands) {
      const names = [...command.matchAll(/ -f ([a-z_]+)=/g)].map((m) => m[1]);
      expect(names.length, command).toBeGreaterThanOrEqual(3);
      for (const name of names) expect(inputs, command).toContain(name);
    }
  });
});

describe("the workflow's npm", () => {
  it("is the version the tests run, and one that moves a tag with OIDC", async () => {
    expect(NPM_VERSION).toMatch(/^11\.\d+\.\d+$/);
    expect(Number(NPM_VERSION.split(".")[1])).toBeGreaterThanOrEqual(21);
    const r = await run(join(shim, "npm"), ["--version"]);
    expect(r.stdout.trim()).toBe(NPM_VERSION);
  });
});
