/** Test-only: repositories with one or both kinds, and their templates, for the tests of `ark templates`. */
import { createTempRepo, type TempRepo } from "@nikovirtala/ledger/testing";
import { commitFiles } from "./ark-mcp.js";
import { runAdrCli, runIssues } from "./for-fixture-tools.js";
import { head } from "./show-fixture.js";

const init = (r: { status: number | null; stderr: string }, what: string) => {
  if (r.status !== 0) throw new Error(`${what} init: ${r.stderr}`);
};

/** A repository with a decision log started, and no other. */
export async function adrOnlyRepo(): Promise<TempRepo> {
  const repo = await createTempRepo({ files: { "README.md": "readme\n" } });
  init(runAdrCli(repo, ["init", "--commit"]), "adr");
  return repo;
}

/** A repository with an issue log started, and no other. */
export async function issuesOnlyRepo(): Promise<TempRepo> {
  const repo = await createTempRepo({ files: { "README.md": "readme\n" } });
  init(runIssues(repo, ["init", "--commit"]), "issues");
  return repo;
}

/** A template of the decision log: `name`, with its one required `scope` section. */
export const template = (name: string, version: number): string =>
  [
    "---",
    `template: ${name}`,
    `version: ${version}`,
    "sections:",
    "  - id: decision",
    "    heading: Decision",
    "    required: true",
    "    guidance: What we do.",
    "  - id: scope",
    "    heading: Scope",
    "    required: true",
    "---",
    "# {{title}}",
    "",
    "## Decision",
    "{{decision}}",
    "",
    "## Scope",
    "{{scope}}",
    "",
  ].join("\n");

/**
 * Both kinds started, with the repository's own template `lite` in the decision log, a template
 * `tiny` in the issue log, a decision template that doesn't parse (`broken`), and one that lacks the
 * required scope section (`noscope`).
 */
export async function bothRepo(): Promise<{ repo: TempRepo; before: string }> {
  const repo = await createTempRepo({ files: { "README.md": "readme\n" } });
  init(runAdrCli(repo, ["init", "--commit"]), "adr");
  init(runIssues(repo, ["init", "--commit"]), "issues");
  const before = head(repo);
  await commitFiles(repo, {
    "docs/adr/templates/lite.md": template("lite", 3),
    "docs/adr/templates/broken.md": "not a template\n",
    "docs/adr/templates/noscope.md": template("noscope", 1).replace(
      "    heading: Scope\n    required: true",
      "    heading: Scope\n    required: false",
    ),
    "docs/issues/templates/tiny.md": [
      "---",
      "template: tiny",
      "version: 2",
      "sections:",
      "  - id: goal",
      "    heading: Goal",
      "    required: true",
      "  - id: done",
      "    heading: Done when",
      "    required: true",
      "---",
      "# {{title}}",
      "",
      "## Goal",
      "{{goal}}",
      "",
      "## Done when",
      "{{done}}",
      "",
    ].join("\n"),
  });
  return { repo, before };
}
