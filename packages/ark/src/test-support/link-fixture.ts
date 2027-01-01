/** Test-only: helpers for the tests of `ark link` and `ark unlink` (and `ark_link`, `ark_unlink`). */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GIT_ENV_ISOLATION } from "@nikovirtala/ledger";
import { createMcpServer, type McpPerson } from "@nikovirtala/ledger/mcp";
import { parse } from "yaml";
import { SHARED_VERBS } from "../shared/index.js";
import { ARK_VERSION, copyRepo, type Repo, runArkCli } from "./ark-mcp.js";

/** The lines `git status --porcelain` prints in `repo`. */
export function porcelain(repo: Repo): string[] {
  const r = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], {
    cwd: repo.root,
    env: { ...process.env, ...repo.env },
    encoding: "utf8",
  });
  return r.stdout.split("\n").filter((l) => l !== "");
}

/** What `git log -1` prints for `format` in `repo`. */
export function lastCommit(repo: Repo, format: string): string {
  const r = spawnSync("git", ["log", "-1", `--format=${format}`], {
    cwd: repo.root,
    env: { ...process.env, ...repo.env },
    encoding: "utf8",
  });
  return r.stdout.trim();
}

/** The number of commits of `repo`. */
export function commitCount(repo: Repo): number {
  const r = spawnSync("git", ["rev-list", "--count", "HEAD"], {
    cwd: repo.root,
    env: { ...process.env, ...repo.env },
    encoding: "utf8",
  });
  return Number(r.stdout.trim());
}

/** The event files under `dir` of `repo` whose type is `type`, parsed. */
export function eventsOf(repo: Repo, dir: string, type: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(`-${type}.yaml`)) {
        out.push(parse(readFileSync(p, "utf8")) as Record<string, unknown>);
      }
    }
  };
  walk(join(repo.root, dir));
  return out;
}

/** A server with the shared tools that its verbs say are available for `kinds`, and a client on it. */
export async function linkClient(
  repo: Repo,
  o: {
    readonly kinds: readonly import("@nikovirtala/ledger").AnyKind[];
    readonly clientName?: string;
    readonly person?: McpPerson;
    readonly fallbackAgent?: string | null;
    /** Left in the environment the tools get, to show that none of it is read (ARK-31). */
    readonly env?: NodeJS.ProcessEnv;
  },
) {
  const tools = SHARED_VERBS.filter(
    (v) =>
      (v.name === "link" || v.name === "unlink" || v.name === "show") &&
      (v.mcp.available?.(o.kinds) ?? true),
  ).map((v) =>
    v.mcp.build({
      cwd: repo.root,
      env: { ...repo.env, ...GIT_ENV_ISOLATION, ...o.env },
      version: ARK_VERSION,
    }),
  );
  const { server } = await createMcpServer({
    name: "ark",
    version: ARK_VERSION,
    specs: [{ name: "ark", tools }],
    person: o.person ?? { email: null, why: "unset" },
    fallbackAgent: o.fallbackAgent ?? null,
    warnings: { write: () => {} },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: o.clientName ?? "link-test", version: "1" });
  await client.connect(clientSide);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** Writes `files` into `repo` and commits them, for a policy or a source the test needs. */
export function commitConfig(repo: Repo, files: Readonly<Record<string, string>>): void {
  const run = (...args: string[]) => {
    const r = spawnSync("git", args, {
      cwd: repo.root,
      env: { ...process.env, ...repo.env },
      encoding: "utf8",
    });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo.root, path)), { recursive: true });
    writeFileSync(join(repo.root, path), text);
    run("add", path);
  }
  run("commit", "-q", "-m", "chore: write config");
}

/** The definitions of every kind `ark` runs, for the `kinds` a tool's `available` is asked about. */
export async function allKinds(): Promise<readonly import("@nikovirtala/ledger").AnyKind[]> {
  const { KINDS } = await import("../kinds.js");
  return Promise.all(KINDS.map((k) => k.loadKind()));
}

/** The definitions of the kinds named in `names`. */
export async function kindsNamed(
  ...names: string[]
): Promise<readonly import("@nikovirtala/ledger").AnyKind[]> {
  const { KINDS } = await import("../kinds.js");
  return Promise.all(KINDS.filter((k) => names.includes(k.name)).map((k) => k.loadKind()));
}

/** `ark …args` in the repository the test is working in, as the built binary runs it. */
export type Ark = (...args: string[]) => ReturnType<typeof runArkCli>;

/** Runs `then` in a copy of `base`, with `ark` running the built binary there (with `env` over the repo's). */
export async function inCopy<T>(
  base: Repo,
  then: (ark: Ark, repo: Awaited<ReturnType<typeof copyRepo>>) => T | Promise<T>,
  env: NodeJS.ProcessEnv = {},
): Promise<T> {
  const repo = await copyRepo(base);
  try {
    return await then((...args) => runArkCli(repo, args, { env }), repo);
  } finally {
    await repo.dispose();
  }
}
