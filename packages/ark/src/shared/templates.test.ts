import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isError, runArkCli, structured, text } from "../test-support/ark-mcp.js";
import { type MountedTool, mountSharedTool } from "../test-support/shared-tool.js";
import { adrOnlyRepo, bothRepo, issuesOnlyRepo } from "../test-support/templates-fixture.js";

// `ark templates` and `ark_templates`: each kind's templates document under its name
// (`ark-templates/v1`), the text, and that both surfaces give the same document (ADR-0012).

interface Doc {
  readonly format: string;
  readonly kinds: Record<string, { readonly format: string; readonly [k: string]: unknown }>;
}

let both: { repo: TempRepo; before: string };
let adrOnly: TempRepo;
let issuesOnly: TempRepo;
let empty: TempRepo;
let tool: MountedTool;
beforeAll(async () => {
  both = await bothRepo();
  adrOnly = await adrOnlyRepo();
  issuesOnly = await issuesOnlyRepo();
  empty = await createTempRepo({ files: { "README.md": "readme\n" } });
  tool = await mountSharedTool(both.repo, "templates");
}, 120_000);
afterAll(async () => {
  await tool?.close();
  await Promise.all([both?.repo, adrOnly, issuesOnly, empty].map((r) => r?.dispose()));
});

const ark = (repo: TempRepo, ...args: string[]) => runArkCli(repo, ["templates", ...args]);
const doc = (repo: TempRepo, ...args: string[]): Doc => {
  const r = ark(repo, ...args, "--json");
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as Doc;
};
/** What `<kind> templates`' own tool returns, as the kind's own `--json` document. */
const names = (d: { templates?: unknown }) =>
  (d.templates as { name: string; source: string }[]).map((t) => [t.name, t.source]);

describe("ark templates --json", { timeout: 60_000 }, () => {
  it("is ark-templates/v1, with each kind's own document under its name, in the kinds' order", () => {
    const d = doc(both.repo);
    expect(Object.keys(d)).toEqual(["format", "kinds"]);
    expect(d.format).toBe("ark-templates/v1");
    expect(Object.keys(d.kinds)).toEqual(["adr", "issues"]);
    expect(d.kinds.adr?.format).toBe("adr-templates/v1");
    expect(d.kinds.issues?.format).toBe("issues-templates/v1");
  });

  it("lists repository templates, built-in ones, and leaves out the invalid ones with a finding", () => {
    const d = doc(both.repo);
    expect(names(d.kinds.adr as never)).toEqual([
      ["lite", "repo"],
      ["madr", "builtin"],
      ["nygard", "repo"],
      ["y-statement", "builtin"],
    ]);
    expect(names(d.kinds.issues as never)).toContainEqual(["tiny", "repo"]);
    expect(
      ((d.kinds.adr?.findings ?? []) as { rule: string; file: string; kind: string }[]).map((f) => [
        f.rule,
        f.file,
        f.kind,
      ]),
    ).toEqual([
      ["template/frontmatter", "docs/adr/templates/broken.md", "decision"],
      ["template/required-section", "docs/adr/templates/noscope.md", "decision"],
    ]);
    expect(d.kinds.issues?.findings).toEqual([]);
  });

  it("holds the document each kind's own tool returns, unchanged", async () => {
    const { listTemplates: adr } = await import("../kinds/adr/templates/list.js");
    const { listTemplates: issues } = await import("../kinds/issues/templates/list.js");
    const { openDecisionLog, readDecisions } = await import("../kinds/adr/log.js");
    const { openIssueLog, readIssues } = await import("../kinds/issues/log.js");
    const gitOptions = { env: both.repo.env };
    const d = doc(both.repo);
    const a = await adr(
      await readDecisions(await openDecisionLog({ cwd: both.repo.root, gitOptions })),
    );
    const i = await issues(
      await readIssues(await openIssueLog({ cwd: both.repo.root, gitOptions })),
    );
    expect(d.kinds.adr).toEqual(JSON.parse(JSON.stringify(a)));
    expect(d.kinds.issues).toEqual(JSON.parse(JSON.stringify(i)));
  });

  it("names the default template of each kind", () => {
    const d = doc(both.repo);
    expect([d.kinds.adr?.default, d.kinds.issues?.default]).toEqual(["nygard", "task"]);
  });

  it("has the one kind a repository has, adr or issues", () => {
    expect(Object.keys(doc(adrOnly).kinds)).toEqual(["adr"]);
    expect(Object.keys(doc(issuesOnly).kinds)).toEqual(["issues"]);
  });

  it("narrows to one kind with --kind", () => {
    expect(Object.keys(doc(both.repo, "--kind", "issues").kinds)).toEqual(["issues"]);
    expect(Object.keys(doc(both.repo, "--kind", "adr").kinds)).toEqual(["adr"]);
  });

  it("reads as of --ref", () => {
    const then = doc(both.repo, "--ref", both.before);
    expect(names(then.kinds.adr as never)).toEqual([
      ["madr", "builtin"],
      ["nygard", "repo"],
      ["y-statement", "builtin"],
    ]);
    expect(then.kinds.adr?.findings).toEqual([]);
  });
});

describe("ark templates: the text", { timeout: 60_000 }, () => {
  it("prints a heading for each kind, its default, and each template with its source and sections", () => {
    const r = ark(both.repo);
    expect(r.status).toBe(0);
    expect(r.stderr).toBe("");
    const lines = r.stdout.split("\n");
    expect(lines.filter((l) => !l.startsWith(" ") && l !== "")).toEqual(["adr", "issues"]);
    expect(r.stdout).toContain("adr\n  default: nygard\n");
    expect(r.stdout).toContain("issues\n  default: task\n");
    expect(r.stdout).toContain("  lite v3 (repo, docs/adr/templates/lite.md)\n");
    expect(r.stdout).toContain("  madr v1 (builtin)\n");
    expect(r.stdout).toContain("  nygard v1 (repo, docs/adr/templates/nygard.md) default\n");
    expect(r.stdout).toContain("    decision: Decision (required) — What we do.\n");
    expect(r.stdout).toContain("    scope: Scope (required)\n");
  });

  it("lists the findings of templates that are left out", () => {
    const out = ark(both.repo).stdout;
    expect(out).toContain("  docs/adr/templates/broken.md:1: error: ");
    expect(out).toContain("[template/frontmatter]");
    expect(out).toContain("[template/required-section]");
  });

  it("prints one heading for a repository with one kind, or narrowed with --kind", () => {
    const headings = (s: string) => s.split("\n").filter((l) => !l.startsWith(" ") && l !== "");
    expect(headings(ark(adrOnly).stdout)).toEqual(["adr"]);
    expect(headings(ark(issuesOnly).stdout)).toEqual(["issues"]);
    expect(headings(ark(both.repo, "--kind", "adr").stdout)).toEqual(["adr"]);
  });
});

describe("ark templates: refusals", { timeout: 60_000 }, () => {
  it.each([
    [["--kind", "plan"], "unknown kind plan; this repository has adr and issues"],
    [["extra"], 'unexpected argument "extra"'],
  ])("exits 2 for `ark templates %s`", (args, message) => {
    const r = ark(both.repo, ...args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain(`ark: error: ${message}`);
  });

  it("exits 2 for a kind the repository doesn't have", () => {
    const r = ark(adrOnly, "--kind", "issues");
    expect(r.status).toBe(2);
    expect(r.stderr).toBe("ark: error: unknown kind issues; this repository has adr\n");
  });

  it("exits 2 in a repository with no kind, and says how to start one", () => {
    const r = ark(empty);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/^ark: error: .*ark adr init.*ark issues init/s);
  });

  it("refuses --root, which names one log, and says which commands read one", () => {
    for (const args of [["--root", "docs/adr"]]) {
      const r = ark(both.repo, ...args);
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("ark templates does not take --root");
      expect(r.stderr).toContain("ark adr");
      expect(r.stderr).toContain("ark issues");
    }
    expect(runArkCli(both.repo, ["--root", "docs/adr", "templates"]).status).toBe(2);
  });

  it("writes the refusal as ark-error/v1 with --json", () => {
    const r = ark(both.repo, "--kind", "plan", "--json");
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout)).toEqual({
      format: "ark-error/v1",
      error: { code: "usage", message: "unknown kind plan; this repository has adr and issues" },
    });
  });
});

describe("ark_templates", { timeout: 60_000 }, () => {
  it("is read-only, takes an optional kind and nothing else", async () => {
    const t = (await tool.client.listTools()).tools[0];
    expect(t?.name).toBe("ark_templates");
    expect(t?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(t?.inputSchema).toMatchObject({ additionalProperties: false });
    expect(Object.keys(t?.inputSchema.properties ?? {})).toEqual(["kind"]);
    expect(t?.inputSchema.required ?? []).toEqual([]);
  });

  it.each([
    [{}, []],
    [{ kind: "adr" }, ["--kind", "adr"]],
    [{ kind: "issues" }, ["--kind", "issues"]],
  ])(
    "returns the document `ark templates --json` prints, byte for byte: %j",
    async (input, args) => {
      const r = await tool.call(input);
      expect(isError(r)).toBe(false);
      const printed = `${JSON.stringify(structured(r), null, 2)}\n`;
      expect(printed).toBe(ark(both.repo, ...args, "--json").stdout);
    },
  );

  it("returns the text of the CLI", async () => {
    expect(text(await tool.call({}))).toBe(ark(both.repo).stdout);
  });

  it("refuses an unknown kind and an input it doesn't take", async () => {
    const r = await tool.call({ kind: "plan" });
    expect(isError(r)).toBe(true);
    expect(text(r)).toMatch(/unknown kind plan; this repository has adr and issues/);
    const bad = await tool.call({ bogus: true }).catch((e: unknown) => e);
    expect(bad instanceof Error || isError(bad)).toBe(true);
  });
});
