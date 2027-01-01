import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyRepo, isError, structured, text } from "../test-support/ark-mcp.js";
import {
  allKinds,
  eventsOf,
  kindsNamed,
  linkClient,
  porcelain,
} from "../test-support/link-fixture.js";
import { type ShowFixture, showRepo } from "../test-support/show-fixture.js";

// `ark_unlink`: written through issues, refused for a decision, and not listed by a server whose
// repository has only adr (ARK-33).

let f: ShowFixture;
beforeAll(async () => {
  f = await showRepo();
}, 120_000);
afterAll(async () => {
  await f.repo.dispose();
});

async function withServer<T>(
  then: (s: {
    call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    repo: Awaited<ReturnType<typeof copyRepo>>;
  }) => Promise<T>,
): Promise<T> {
  const repo = await copyRepo(f.repo);
  const c = await linkClient(repo, {
    kinds: await allKinds(),
    person: { email: "nikovirtala@users.noreply.github.com" },
    clientName: "kiro-cli",
  });
  try {
    return await then({ repo, call: (name, args) => c.client.callTool({ name, arguments: args }) });
  } finally {
    await c.close();
    await repo.dispose();
  }
}

const unlinked = (repo: { root: string; env: NodeJS.ProcessEnv }, subject: string) =>
  eventsOf(repo, "docs/issues/events", "unlinked").filter((e) => e.subject === subject);

describe("ark_unlink", { timeout: 60_000 }, () => {
  it("removes a link through the issue and returns its write document", async () => {
    await withServer(async ({ call, repo }) => {
      const r = await call("ark_unlink", { id: "?1", to: "ADR-1", rel: "implements" });
      expect(isError(r), text(r)).toBe(false);
      expect(structured(r)).toMatchObject({
        format: "issues-write/v1",
        command: "unlink",
        ok: true,
      });
      expect(text(r)).toMatch(/Unlinked \?1 \(\w+\) implements ADR-1\n/);
      expect(unlinked(repo, f.issue.impl)[0]?.data).toMatchObject({
        rel: "implements",
        to: `adr:${f.decision.base}`,
      });
      expect(unlinked(repo, f.issue.impl)[0]?.actor).toMatchObject({
        agent: "kiro-cli",
        on_behalf_of: "nikovirtala@users.noreply.github.com",
      });
    });
  });

  it("removes the only relation when rel is left out", async () => {
    await withServer(async ({ call, repo }) => {
      const r = await call("ark_unlink", { id: "?4", to: "?3" });
      expect(isError(r), text(r)).toBe(false);
      expect(unlinked(repo, f.issue.blocked)[0]?.data).toMatchObject({ rel: "depends-on" });
      expect(text(r)).toMatch(/Unlinked \?4 \(\w+\) from \?3\n/);
    });
  });

  it("removes a stored link to a plan, which ark_link refuses to write", async () => {
    await withServer(async ({ call, repo }) => {
      const dir = join(repo.root, "docs/issues/events", f.issue.impl);
      const file = readdirSync(dir).find((n) => n.endsWith("-linked.yaml")) as string;
      const body = readFileSync(join(dir, file), "utf8")
        .replace(/^id: .*$/m, "id: 01M8M22JJ2W2ERKM88SZF1RYGR")
        .replace(/^at: .*$/m, "at: 2030-01-01T10:00:00Z")
        .replace(/^ {2}rel: .*$/m, "  rel: part-of")
        .replace(/^ {2}to: .*$/m, "  to: plan:abcd1234");
      writeFileSync(join(dir, "20300101T100000Z-rygr-linked.yaml"), body);
      expect(
        isError(await call("ark_link", { id: "?1", to: "plan:abcd1234", rel: "part-of" })),
      ).toBe(true);
      const r = await call("ark_unlink", { id: "?1", to: "plan:abcd1234", rel: "part-of" });
      expect(isError(r), text(r)).toBe(false);
      expect(unlinked(repo, f.issue.impl)[0]?.data).toMatchObject({
        rel: "part-of",
        to: "plan:abcd1234",
      });
    });
  });

  it("refuses a decision and writes nothing (ARK-33)", async () => {
    await withServer(async ({ call, repo }) => {
      const before = porcelain(repo);
      for (const args of [
        { id: "ADR-1", to: "ADR-2" },
        { id: "ADR-1", to: "ADR-2", rel: "relates-to" },
      ]) {
        const r = await call("ark_unlink", args);
        expect(isError(r)).toBe(true);
        expect(text(r)).toBe(
          "usage: adr has no event that removes a link, so ADR-0001 can't be unlinked",
        );
      }
      expect(porcelain(repo)).toEqual(before);
    });
  });

  it("refuses a relation the issue's event doesn't carry", async () => {
    await withServer(async ({ call }) => {
      const r = await call("ark_unlink", { id: "?1", to: "ADR-1", rel: "refines" });
      expect(isError(r)).toBe(true);
      expect(text(r)).toBe(
        "usage: unknown relation refines; issues can remove depends-on, part-of, relates-to and implements",
      );
    });
  });
});

describe("the tools a server lists (ARK-33)", { timeout: 60_000 }, () => {
  const names = async (kinds: readonly string[]) => {
    const repo = await copyRepo(f.repo);
    const c = await linkClient(repo, { kinds: await kindsNamed(...kinds) });
    try {
      return (await c.client.listTools()).tools.map((t) => t.name);
    } finally {
      await c.close();
      await repo.dispose();
    }
  };

  it("omits ark_unlink, and lists ark_link, when only adr is present", async () => {
    expect(await names(["adr"])).toEqual(["ark_show", "ark_link"]);
  });

  it.each([[["issues"]], [["adr", "issues"]]])("lists both when %j is present", async (kinds) => {
    expect(await names(kinds)).toEqual(["ark_show", "ark_link", "ark_unlink"]);
  });
});
