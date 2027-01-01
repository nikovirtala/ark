/**
 * Test-only helpers for the merge driver's end-to-end tests: temp repos whose adr and issues logs
 * commit their `index.md`, with or without the clone's merge driver, and real git operations on
 * branches that each wrote a log.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TempRepo } from "@nikovirtala/ledger/testing";
import { expect } from "vitest";
import { type ForeignArk, foreignArk } from "../../../test-support/foreign-ark.js";
import { ADR_CLI, CLI, hooksRepo, type IssuesRun, runGit, runIssues } from "./cli.js";

export type Tool = "adr" | "issues";

export const ROOT: Record<Tool, string> = { adr: "docs/adr", issues: "docs/issues" };

const ADR_SECTIONS = [
  "--section",
  "context=We need it.",
  "--section",
  "decision=We will do it.",
  "--section",
  "scope=services/orders",
  "--section",
  "consequences=One more thing.",
];
const ISSUE_SECTIONS = ["--section", "goal=Do the thing.", "--section", "done=It is done."];

/**
 * Each repo's `ark` that fails, which is first on the PATH of every command these helpers run.
 * Neither the hooks nor the merge drivers may start it (ARK-45), so the tests read `ran()`.
 */
const FOREIGN = new WeakMap<TempRepo, ForeignArk>();

/** The environment of a helper's command: the PATH with the foreign `ark` first, if the repo has one. */
const envOf = (repo: TempRepo): NodeJS.ProcessEnv => FOREIGN.get(repo)?.env ?? {};

/** Whether the foreign `ark` of `repo` was started by anything. */
export const foreignArkRan = (repo: TempRepo): boolean => FOREIGN.get(repo)?.ran() ?? false;

/** `<tool> …args` in `repo`, expecting it to succeed. */
export function ark(repo: TempRepo, tool: Tool, args: readonly string[]): IssuesRun {
  const r = runIssues(repo, args, { cli: tool === "adr" ? ADR_CLI : CLI, env: envOf(repo) });
  expect(r.status, `${tool} ${args.join(" ")}\n${r.stdout}\n${r.stderr}`).toBe(0);
  return r;
}

/** `git …args` in `repo`, expecting it to succeed; stdout. */
export function git(repo: TempRepo, ...args: string[]): string {
  const r = runGit(repo, args, { env: envOf(repo) });
  expect(r.status, `git ${args.join(" ")}\n${r.stdout}\n${r.stderr}`).toBe(0);
  return r.stdout;
}

/**
 * A repo with the tool's log set up like `init --setup` leaves it, its index committed, and (with
 * `driver`, the default) the clone's merge driver installed by the tool's own `hooks install`,
 * which is `ark hooks install`. The tools are linked into `node_modules/.bin`, where the driver
 * looks first, and an `ark` that fails is first on the PATH, which it must not run (ARK-45).
 */
export async function driverRepo(
  tool: Tool,
  o: { readonly driver?: boolean } = {},
): Promise<TempRepo> {
  const repo = await hooksRepo();
  FOREIGN.set(repo, await foreignArk(repo));
  ark(repo, tool, ["init", "--commit"]);
  const config = join(repo.root, ROOT[tool], `${tool}.toml`);
  const text = await readFile(config, "utf8");
  await writeFile(
    config,
    text.includes('index = "none"')
      ? text.replace('index = "none"', 'index = "committed"')
      : text.replace("[log]\n", '[log]\nindex = "committed"\n'),
  );
  git(repo, "add", config);
  git(repo, "commit", "-q", "-m", "chore: commit the index");
  ark(repo, tool, ["index", "--commit"]);
  ark(repo, tool, [
    "init",
    "--setup",
    "--no-commit",
    "--no-mcp",
    "--no-hooks",
    "--harness",
    "claude",
  ]);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "chore: set up the log");
  if (o.driver !== false) ark(repo, tool, ["hooks", "install"]);
  return repo;
}

/**
 * Opens one issue or proposes one decision on the current branch, committing unless
 * `o.commit` is false (it is then staged); its id.
 */
export function openOne(
  repo: TempRepo,
  tool: Tool,
  title: string,
  o: { readonly commit?: boolean } = {},
): string {
  const sections = tool === "adr" ? ADR_SECTIONS : ISSUE_SECTIONS;
  const args = [
    "new",
    title,
    ...sections,
    o.commit === false ? "--no-commit" : "--commit",
    "--json",
  ];
  const r = ark(repo, tool, args);
  const doc = JSON.parse(r.stdout) as { issue?: { id: string }; decision?: { id: string } };
  const id = (tool === "adr" ? doc.decision?.id : doc.issue?.id) ?? "";
  expect(id).not.toBe("");
  return id;
}

/** Accepts a decision on the current branch, committing. */
export function accept(repo: TempRepo, id: string): void {
  ark(repo, "adr", ["accept", id, "--commit"]);
}

/** The commits of `range`, oldest first, with the files each touches. */
export function logStat(repo: TempRepo, range: string): string {
  return git(repo, "log", "--reverse", "--stat", "--format=%h %s", range);
}

/** The shas of `range`, oldest first. */
export function shas(repo: TempRepo, range: string): string[] {
  return git(repo, "rev-list", "--reverse", range).trim().split("\n").filter(Boolean);
}

/**
 * `<tool> index --check` at `commit` (checked out detached), for each commit of `range`; leaves
 * HEAD on `back`. Returns the stderr and stdout of the first that fails, else `null`.
 */
export function indexFreshAt(
  repo: TempRepo,
  tool: Tool,
  range: string,
  back: string,
): string | null {
  try {
    for (const sha of shas(repo, range)) {
      git(repo, "checkout", "-q", "--detach", sha);
      const r = runIssues(repo, ["index", "--check"], {
        cli: tool === "adr" ? ADR_CLI : CLI,
        env: envOf(repo),
      });
      if (r.status !== 0) return `${sha}: ${r.stdout}${r.stderr}`;
    }
    return null;
  } finally {
    git(repo, "checkout", "-q", back);
  }
}

/** The `index.md` of the work tree. */
export async function indexText(repo: TempRepo, tool: Tool): Promise<string> {
  return readFile(join(repo.root, ROOT[tool], "index.md"), "utf8");
}

/** What `forkedLogs` leaves: main and topic each wrote the log after they forked. */
export interface Forked extends AsyncDisposable {
  readonly repo: TempRepo;
  /** The id topic opened (and, for adr, accepted). */
  readonly topic: string;
  /** The id main opened (and, for adr, accepted). */
  readonly main: string;
}

/**
 * A `driverRepo` where topic and main each opened one subject after the fork (adr: and accepted
 * it), on `main`. Their `index.md` files conflict as text.
 */
export async function forkedLogs(
  tool: Tool,
  o: { readonly driver?: boolean } = {},
): Promise<Forked> {
  const repo = await driverRepo(tool, o);
  git(repo, "checkout", "-q", "-b", "topic");
  const topic = openOne(repo, tool, "Topic work");
  if (tool === "adr") accept(repo, topic);
  git(repo, "checkout", "-q", "main");
  const main = openOne(repo, tool, "Main work");
  if (tool === "adr") accept(repo, main);
  return { repo, topic, main, [Symbol.asyncDispose]: () => repo[Symbol.asyncDispose]() };
}

/**
 * Whether the git the tests run labels the sides of a merge for its driver (`%S %X %Y`, from git
 * 2.44), which a lone `git cherry-pick`, a merge that leaves no state, needs to be identified.
 */
export function gitPassesLabels(repo: TempRepo): boolean {
  const m = /git version (\d+)\.(\d+)/.exec(git(repo, "--version"));
  const [major, minor] = [Number(m?.[1]), Number(m?.[2])];
  return major > 2 || (major === 2 && minor >= 44);
}
