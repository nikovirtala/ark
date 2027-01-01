import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ARK_TOOLS } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { ADR_CLI, CLI, cliRepo, runGit, runIssues } from "./test-support/cli.js";

// The rule behind ?89: when a ledger tool's log commits its index, `init --setup` writes the merge
// attribute line for it, and the per-clone install configures the driver that line names. A tool
// added to ARK_TOOLS gets the rule checked here without a test of its own.
const CLIS: Record<string, string> = { adr: ADR_CLI, issues: CLI };

/** Sets `[log] index = "committed"` in `<dir>/<tool>.toml` (`dir` is "" for the repo's own). */
async function commitIndex(repoRoot: string, tool: string, dir: string): Promise<void> {
  const config = join(repoRoot, dir, `${tool}.toml`);
  const text = await readFile(config, "utf8");
  await writeFile(
    config,
    text.includes('index = "none"')
      ? text.replace('index = "none"', 'index = "committed"')
      : text.replace("[log]\n", '[log]\nindex = "committed"\n'),
  );
}

describe.each(ARK_TOOLS.map((t) => [t.tool, t] as const))("%s's merge driver", (name, tool) => {
  const roots = [tool.defaultRoot, "docs/custom-log"];

  it.each(roots)(
    "is named by the attribute line for a log at %s and installed per clone",
    async (root) => {
      const cli = CLIS[name];
      expect(cli, `no CLI for ${name} in this test`).toBeDefined();
      const repo = await cliRepo();
      try {
        const run = (args: string[]) => runIssues(repo, args, { cli: cli as string });
        const rootArgs = root === tool.defaultRoot ? [] : ["--root", root];
        expect(run([...rootArgs, "init", "--no-commit"]).status).toBe(0);
        await commitIndex(repo.root, name, root === tool.defaultRoot ? root : "");
        const setup = run([...rootArgs, "init", "--setup", "--no-commit"]);
        expect(setup.status, setup.stderr).toBe(0);

        // init --setup writes the line for the committed index, next to the events' line …
        const attributes = (await readFile(join(repo.root, ".gitattributes"), "utf8")).split("\n");
        const line = attributes.find((l) => l.startsWith(`${root}/index.md `));
        expect(line, `.gitattributes lacks the index line:\n${attributes.join("\n")}`).toBe(
          `${root}/index.md merge=${name}-index`,
        );
        expect(attributes).toContain(`${root}/events/** linguist-generated=true`);
        const driver = /merge=(\S+)$/.exec(line ?? "")?.[1] ?? "";

        // … git applies it to the log's index.md …
        const attr = runGit(repo, ["check-attr", "merge", `${root}/index.md`]);
        expect(attr.stdout.trim()).toBe(`${root}/index.md: merge: ${driver}`);

        // … and the driver it names is missing until the clone installs it, then configured.
        const configured = () =>
          runGit(repo, ["config", "--local", "--get", `merge.${driver}.driver`]).stdout;
        expect(configured()).toBe("");
        const install = run([...rootArgs, "hooks", "install"]);
        expect(install.status, install.stderr).toBe(0);
        expect(configured()).toContain(`ark_run ark ${name} `);
        expect(configured()).toContain("index --merge --");
        expect(
          runGit(repo, ["config", "--local", "--get", `merge.${driver}.recursive`]).stdout,
        ).toBe("text\n");
      } finally {
        await repo.dispose();
      }
    },
  );

  it("writes no attribute line for a log that doesn't commit its index", async () => {
    const repo = await cliRepo();
    try {
      const cli = CLIS[name] as string;
      expect(runIssues(repo, ["init", "--no-commit"], { cli }).status).toBe(0);
      expect(runIssues(repo, ["init", "--setup", "--no-commit"], { cli }).status).toBe(0);
      const text = await readFile(join(repo.root, ".gitattributes"), "utf8");
      expect(text).not.toContain("merge=");
      expect(runIssues(repo, ["hooks", "install"], { cli }).stdout).not.toContain("merge driver");
      expect(runGit(repo, ["config", "--local", "--get-regexp", "^merge\\."]).stdout).toBe("");
    } finally {
      await repo.dispose();
    }
  });

  it("is left out by --no-gitattributes", async () => {
    const repo = await cliRepo();
    try {
      const cli = CLIS[name] as string;
      expect(runIssues(repo, ["init", "--no-commit"], { cli }).status).toBe(0);
      await commitIndex(repo.root, name, tool.defaultRoot);
      expect(
        runIssues(repo, ["init", "--setup", "--no-gitattributes", "--no-commit"], { cli }).status,
      ).toBe(0);
      await expect(readFile(join(repo.root, ".gitattributes"), "utf8")).rejects.toThrow();
    } finally {
      await repo.dispose();
    }
  });
});
