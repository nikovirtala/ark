import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * Every job that can ask npm for a token runs in a GitHub environment (ADR-0029, ?179). npm's
 * trusted publisher names a workflow file and an optional environment, and no branch, so a branch
 * with an edited copy of the file that runs on its own push gets a token unless the job's
 * environment keeps that run out: only `main` may deploy to `release` and `promote`
 * (RELEASING.md, which has the owner's steps that make it so).
 */
interface Job {
  environment?: string | { name?: string };
  permissions?: Record<string, string> | string;
}
interface Workflow {
  permissions?: Record<string, string> | string;
  jobs: Record<string, Job>;
}

const read = (url: URL): Workflow => parse(readFileSync(url, "utf8"));

/** The workflow files that have a token job, and the environment that job must run in. */
const WORKFLOWS: [file: string, url: URL, environment: string][] = [
  ["release.yml", new URL("../../../../.github/workflows/release.yml", import.meta.url), "release"],
  ["promote.yml", new URL("../../../../.github/workflows/promote.yml", import.meta.url), "promote"],
];

const environmentOf = (job: Job): string | undefined =>
  typeof job.environment === "string" ? job.environment : job.environment?.name;

/**
 * Whether `job` can ask for an OIDC token: `id-token: write` in its own permissions, or, when it has
 * none, in the workflow's. (`write-all` includes it.)
 */
function canAskForToken(doc: Workflow, job: Job): boolean {
  const permissions = job.permissions ?? doc.permissions;
  if (permissions === "write-all") return true;
  return typeof permissions === "object" && permissions["id-token"] === "write";
}

/** The jobs of `doc` that can ask for a token and don't run in the environment `expected`. */
function unprotectedTokenJobs(doc: Workflow, expected: string): string[] {
  return Object.entries(doc.jobs)
    .filter(([, job]) => canAskForToken(doc, job) && environmentOf(job) !== expected)
    .map(([name]) => name);
}

describe.each(WORKFLOWS)(".github/workflows/%s", (_file, url, environment) => {
  const workflow = read(url);
  const tokenJobs = Object.entries(workflow.jobs)
    .filter(([, job]) => canAskForToken(workflow, job))
    .map(([name]) => name);

  it(`runs every job with id-token: write in the environment ${environment}`, () => {
    expect(tokenJobs, "a workflow that can ask npm for a token has a job that does").not.toEqual(
      [],
    );
    expect(unprotectedTokenJobs(workflow, environment)).toEqual([]);
  });

  it("gives no other job the environment, so none waits for a gate it doesn't need", () => {
    const withEnvironment = Object.entries(workflow.jobs)
      .filter(([, job]) => job.environment !== undefined)
      .map(([name]) => name);
    expect(withEnvironment).toEqual(tokenJobs);
  });

  it("fails a token job with no environment, one in another, and a workflow-wide token", () => {
    for (const name of tokenJobs) {
      const bare = structuredClone(workflow);
      delete bare.jobs[name]?.environment;
      expect(unprotectedTokenJobs(bare, environment)).toEqual([name]);

      const other = structuredClone(workflow);
      const job = other.jobs[name];
      if (job) job.environment = "staging";
      expect(unprotectedTokenJobs(other, environment)).toEqual([name]);

      const named = structuredClone(workflow);
      const objectForm = named.jobs[name];
      if (objectForm) objectForm.environment = { name: environment };
      expect(unprotectedTokenJobs(named, environment)).toEqual([]);
    }

    // `id-token: write` set for the whole workflow reaches every job that sets no permissions.
    const wide = structuredClone(workflow);
    wide.permissions = { "id-token": "write" };
    for (const job of Object.values(wide.jobs)) delete job.permissions;
    expect(unprotectedTokenJobs(wide, environment).length).toBeGreaterThan(0);
  });
});

describe("the rule", () => {
  it("passes a workflow with no job that asks for a token", () => {
    const doc: Workflow = { permissions: {}, jobs: { a: { permissions: { contents: "read" } } } };
    expect(unprotectedTokenJobs(doc, "release")).toEqual([]);
  });

  it("names the job that asks for a token and has no environment", () => {
    const doc: Workflow = {
      permissions: {},
      jobs: {
        a: { permissions: { contents: "read" } },
        b: { permissions: { "id-token": "write" } },
        c: { permissions: { "id-token": "write" }, environment: "release" },
      },
    };
    expect(unprotectedTokenJobs(doc, "release")).toEqual(["b"]);
  });
});
