import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { NotARepositoryError, UsageError } from "@nikovirtala/ledger";
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterEach, describe, expect, it } from "vitest";
import { seedDecision } from "../kinds/adr/test-support/cli.js";
import { seedIssue } from "../kinds/issues/test-support/cli.js";
import { connectKind } from "../test-support/ark-kind-servers.js";
import {
  ARK_VERSION,
  type Connection,
  connect,
  mcpError,
  runArkCli,
  toolNames,
} from "../test-support/ark-mcp.js";
import { createArkMcpServer } from "./server.js";

// ARK-18 and ARK-46, the server's half: `ark mcp` serves the kinds the repository has, read once at
// start, and a kind it hasn't contributes nothing.

const repos: TempRepo[] = [];
const open: Connection[] = [];
afterEach(async () => {
  for (const c of open.splice(0)) await c.close();
  for (const r of repos.splice(0)) await r.dispose();
});

async function repoWith(files: Record<string, string> = {}): Promise<TempRepo> {
  const r = await createTempRepo({ files: { "README.md": "x\n", ...files } });
  repos.push(r);
  return r;
}
async function connected(r: TempRepo, o: Parameters<typeof connect>[1] = {}) {
  const c = await connect(r, o);
  open.push(c);
  return c;
}
async function names(c: Connection) {
  const { client } = c;
  return {
    tools: await toolNames(client),
    prompts: (await client.listPrompts()).prompts.map((p) => p.name),
    resources: (await client.listResources()).resources.map((r) => r.uri),
    templates: (await client.listResourceTemplates()).resourceTemplates.map((t) => t.uriTemplate),
    skills: (
      (await client.request({ method: "skills/list", params: {} }, ResultSchema)) as {
        skills?: { uri: string }[];
      }
    ).skills?.map((s) => s.uri),
    instructions: client.getInstructions() ?? "",
  };
}

const PREFIX = { adr: "adr_", issues: "issues_" };
/** True when every name of `list` starts with the prefix. */
const only = (list: readonly string[], prefix: string) => list.every((n) => n.startsWith(prefix));

describe("a repository with one kind", { timeout: 60_000 }, () => {
  it.each([
    ["adr", "its config file", { "docs/adr/adr.toml": "[policy]\nauto_commit = true\n" }],
    ["issues", "its config file", { "docs/issues/issues.toml": "[policy]\nauto_commit = true\n" }],
    ["adr", "its config file at the repository root", { "adr.toml": "" }],
    ["issues", "its config file at the repository root", { "issues.toml": "" }],
  ] as const)(
    "lists only %s's tools, prompts, resources, templates and skill, with %s",
    async (kind, _how, files) => {
      const r = await repoWith(files);
      const got = await names(await connected(r));
      const other = kind === "adr" ? "issues" : "adr";
      const direct = await connectKind(kind, r);
      open.push(direct);
      // What the kind's own server lists: the same tools, in the same order.
      expect(got.tools).toEqual(await toolNames(direct.client));
      expect(got.tools.length).toBeGreaterThan(0);
      for (const list of [got.tools, got.prompts]) expect(only(list, PREFIX[kind])).toBe(true);
      expect(got.resources.every((u) => u.startsWith(`${kind}://`))).toBe(true);
      expect(got.templates.every((u) => u.startsWith(`${kind}://`))).toBe(true);
      expect(got.resources.length + got.templates.length).toBeGreaterThan(0);
      expect(got.skills).toEqual([`skill://${kind}/SKILL.md`]);
      expect(got.instructions).toContain(`skill://${kind}/SKILL.md`);
      expect(got.instructions).not.toContain(`skill://${other}/SKILL.md`);
      // A tool of the kind that isn't there is unknown, as for any name.
      const err = await mcpError(
        (await connected(r)).client.callTool({
          name: kind === "adr" ? "issues_list" : "adr_list",
          arguments: {},
        }),
      );
      expect(err.code).toBe(-32602);
      expect(err.message).toContain(`unknown tool ${kind === "adr" ? "issues_list" : "adr_list"}`);
    },
  );

  it("serves a kind that has events and no config file, with the default policies", async () => {
    const r = await repoWith();
    await seedDecision(r, "Use Postgres", { accept: false });
    const adr = await names(await connected(r));
    expect(only(adr.tools, "adr_")).toBe(true);
    const direct = await connectKind("adr", r);
    open.push(direct);
    expect(adr.tools).toEqual(await toolNames(direct.client));
    // The default policy lists no decision tool.
    expect(adr.tools).not.toContain("adr_accept");
    expect(adr.tools).toContain("adr_propose");

    const r2 = await repoWith();
    await seedIssue(r2, "Login fails");
    const issues = await names(await connected(r2));
    expect(only(issues.tools, "issues_")).toBe(true);
    const direct2 = await connectKind("issues", r2);
    open.push(direct2);
    expect(issues.tools).toEqual(await toolNames(direct2.client));
  });

  it("keeps the tools of both logs in a repository with events and no config file", async () => {
    const r = await repoWith();
    await seedDecision(r, "Use Postgres", { accept: false });
    await seedIssue(r, "Login fails");
    const got = await names(await connected(r));
    const adr = await connectKind("adr", r);
    const issues = await connectKind("issues", r);
    open.push(adr, issues);
    expect(got.tools).toEqual([
      ...(await toolNames(adr.client)),
      ...(await toolNames(issues.client)),
    ]);
    expect(got.skills?.sort()).toEqual(["skill://adr/SKILL.md", "skill://issues/SKILL.md"]);
  });

  it("serves a kind whose config at the repository root puts its log elsewhere", async () => {
    const r = await repoWith({ "adr.toml": '[log]\nroot = "records/adr"\n' });
    const got = await names(await connected(r));
    expect(got.tools.length).toBeGreaterThan(0);
    expect(only(got.tools, "adr_")).toBe(true);
    // And it reads that log: a proposal lands there.
    const c = await connected(r, { env: { ARK_ON_BEHALF_OF: "a@example.com" } });
    const res = await c.client.callTool({
      name: "adr_propose",
      arguments: {
        title: "Use Rust",
        sections: { context: "c", decision: "d", scope: "s", consequences: "q" },
      },
    });
    expect((res as { isError?: boolean }).isError).toBeUndefined();
    const written = (res.structuredContent as { written: string[] }).written;
    expect(written.every((w) => w.startsWith("records/adr/"))).toBe(true);
  });

  it("reads which kinds there are once, when the server starts", async () => {
    const r = await repoWith({ "docs/adr/adr.toml": "" });
    const c = await connected(r);
    const before = await names(c);
    await mkdir(join(r.root, "docs/issues"), { recursive: true });
    await writeFile(join(r.root, "docs/issues/issues.toml"), "");
    expect(await names(c)).toEqual(before);
    // A server started now has both.
    expect((await names(await connected(r))).tools.some((t) => t.startsWith("issues_"))).toBe(true);
  });
});

describe("a repository with no kind", { timeout: 60_000 }, () => {
  const NAMES = "ark adr init and ark issues init";

  it("exits 2 and names the commands that start a log", async () => {
    const r = await repoWith();
    const out = runArkCli(r, ["mcp"]);
    expect(out.status).toBe(2);
    expect(out.stdout).toBe("");
    expect(out.stderr).toBe(
      `ark: error: this repository has no adr or issues log; start one with ${NAMES}\n`,
    );
  });

  it.each([
    [
      "an empty docs/adr folder",
      async (r: TempRepo) => mkdir(join(r.root, "docs/adr"), { recursive: true }),
    ],
    ["a README.md in docs/adr", async (r: TempRepo) => r.write("docs/adr/README.md", "x\n")],
    [
      "a folder docs/issues/events with nothing in it",
      async (r: TempRepo) =>
        mkdir(join(r.root, "docs/issues/events/abcd1234"), { recursive: true }),
    ],
    [
      "a stray file in an events folder",
      async (r: TempRepo) => r.write("docs/adr/events/abcd1234/notes.txt", "x\n"),
    ],
    ["a config file in another folder", async (r: TempRepo) => r.write("docs/other/adr.toml", "")],
  ])("doesn't count %s as a kind", async (_what, make) => {
    const r = await repoWith();
    await make(r);
    const out = runArkCli(r, ["mcp"]);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain(NAMES);
  });

  it("makes createArkMcpServer throw a UsageError that names them", async () => {
    const r = await repoWith();
    const err = await createArkMcpServer({
      cwd: r.root,
      version: ARK_VERSION,
      person: { email: "a@example.com" },
      fallbackAgent: null,
      gitEnv: r.env,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UsageError);
    expect((err as UsageError).message).toContain(NAMES);
  });

  it("exits 2 outside a git repository, and createArkMcpServer throws NotARepositoryError", async () => {
    const r = await repoWith();
    const outside = { root: join(r.root, ".."), env: r.env };
    const out = runArkCli(outside, ["mcp"]);
    expect(out.status).toBe(2);
    expect(out.stderr).toMatch(/^ark: error: not a git repository/);
    await expect(
      createArkMcpServer({
        cwd: outside.root,
        version: ARK_VERSION,
        person: { email: "a@example.com" },
        fallbackAgent: null,
        gitEnv: r.env,
      }),
    ).rejects.toBeInstanceOf(NotARepositoryError);
  });

  it("exits 2 for a config of a present kind that is invalid, before serving", async () => {
    const r = await repoWith({ "docs/adr/adr.toml": '[policy]\nmcp_can_decide = "yes"\n' });
    const out = runArkCli(r, ["mcp"]);
    expect(out.status).toBe(2);
    expect(out.stderr).toMatch(/^ark: error: .*mcp_can_decide/);
  });
});
