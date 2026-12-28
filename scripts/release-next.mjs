// The release's dist-tag, for .github/workflows/release.yml (ADR-0029): every release goes to
// `next`, and only promote.yml moves `latest`. The tag is part of Changesets' publish plan, and
// neither changesets/action/select-mode nor /pack takes one, `changeset publish` refuses --tag when
// it publishes from a pack folder, and `changeset publish-plan` (3.2.0) has no --tag, though the
// code behind it takes one. So the pack job makes the plan here: the CLI's own `publish-plan`,
// with `tag` set to `next` on each entry it publishes. The publish job checks the plan it is
// about to publish with `guard`.
//
//   node scripts/release-next.mjs plan <file>     writes the publish plan, every entry on `next`
//   node scripts/release-next.mjs guard <path>    exits 1 unless every entry of the plan at <path>
//                                                 (a publish-plan.json, or a folder holding one)
//                                                 is for `next`; an empty plan passes
//
// Both run in the current directory, which must be the workspace's root.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

/** The only dist-tag a release publishes to. */
export const TAG = "next";

/**
 * The problems that stop a publish: a plan that isn't a version 1 plan, an entry that isn't a
 * `publish` or `tag-only` release, and a `publish` entry whose tag isn't `next`. Empty for a
 * plan that is empty or has only `next` entries. A shape this doesn't know is a problem, so a
 * Changesets release that changes the plan can't slip an entry through.
 */
export function planProblems(document) {
  if (
    typeof document !== "object" ||
    document === null ||
    document.version !== 1 ||
    !Array.isArray(document.plan) ||
    !document.plan.every(Array.isArray)
  ) {
    return ["the file isn't a version 1 publish plan ({ version: 1, plan: [[…], …] })"];
  }
  const problems = [];
  for (const entry of document.plan.flat()) {
    const label = `${entry?.name}@${entry?.version}`;
    if (entry?.kind === "publish") {
      if (entry.tag !== TAG)
        problems.push(`${label} would publish to "${entry.tag}", not "${TAG}"`);
    } else if (entry?.kind !== "tag-only") {
      problems.push(`${label} has an unknown kind: ${JSON.stringify(entry?.kind)}`);
    }
  }
  return problems;
}

/** The plan file at `path`: itself, or `publish-plan.json` in the folder `path` names. */
export function planFile(path) {
  return existsSync(path) && statSync(path).isDirectory() ? join(path, "publish-plan.json") : path;
}

/** `document` (a publish plan) with `tag` set to `TAG` on every entry that publishes. */
export function withTag(document) {
  return {
    ...document,
    plan: document.plan.map((chunk) =>
      chunk.map((entry) => (entry.kind === "publish" ? { ...entry, tag: TAG } : entry)),
    ),
  };
}

function changeset(args) {
  const cli = createRequire(import.meta.url).resolve("@changesets/cli/bin.js");
  return spawnSync(process.execPath, [cli, ...args], { stdio: "inherit" }).status ?? 1;
}

function fail(message) {
  console.error(`release-next: ${message}`);
  process.exit(1);
}

function main(argv) {
  const [command, path, ...rest] = argv;
  if (path === undefined || rest.length > 0) fail("usage: release-next.mjs plan|guard <path>");
  if (command === "plan") {
    const status = changeset(["publish-plan", "--output", path]);
    if (status !== 0) fail(`changeset publish-plan failed with exit code ${status}`);
    const document = JSON.parse(readFileSync(path, "utf8"));
    const shape = planProblems(document).filter((p) => p.startsWith("the file"));
    if (shape.length > 0) fail(`${shape[0]}: ${path}`);
    writeFileSync(path, JSON.stringify(withTag(document), undefined, 2));
    return;
  }
  if (command !== "guard") fail(`unknown command "${command}" (plan or guard)`);
  const file = planFile(path);
  let document;
  try {
    document = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    fail(`can't read the publish plan ${file}: ${err.message}`);
  }
  const problems = planProblems(document);
  if (problems.length > 0) {
    for (const p of problems) console.error(`release-next: ${p}`);
    fail(`refusing to publish: ${problems.length} problem(s) in ${file}`);
  }
  const count = document.plan.flat().filter((e) => e.kind === "publish").length;
  console.log(`release-next: ${count} package(s) to publish, all to "${TAG}"`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
