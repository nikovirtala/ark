import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// vitest.config.ts gives each kind that needs a setting of its own a project, and the project `ark`
// everything else. A test file that no project includes is never run, and nothing says so; one that
// two projects include runs twice. So every *.test.ts under src runs in exactly one project.
const PACKAGE = fileURLToPath(new URL("..", import.meta.url));

/** The test files under src, relative to the package. */
function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return testFiles(path);
    return e.name.endsWith(".test.ts") ? [relative(PACKAGE, path).split("\\").join("/")] : [];
  });
}

it("runs every test file under src in exactly one project", () => {
  const listed = spawnSync("pnpm", ["exec", "vitest", "list", "--filesOnly"], {
    cwd: PACKAGE,
    encoding: "utf8",
  });
  expect(listed.status, listed.stderr).toBe(0);
  const runs = new Map<string, string[]>();
  for (const line of listed.stdout.split("\n")) {
    const m = /^\[([^\]]+)\] (src\/\S+\.test\.ts)$/.exec(line.trim());
    if (m?.[1] !== undefined && m[2] !== undefined)
      runs.set(m[2], [...(runs.get(m[2]) ?? []), m[1]]);
  }
  const files = testFiles(join(PACKAGE, "src")).sort();
  expect(files.length).toBeGreaterThan(0);
  expect(
    files.filter((f) => !runs.has(f)),
    "never run",
  ).toEqual([]);
  expect(
    [...runs].filter(([, projects]) => projects.length !== 1).map(([f]) => f),
    "run more than once",
  ).toEqual([]);
  expect([...runs.keys()].sort()).toEqual(files);
}, 120_000);
