import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const README = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
const SRC = fileURLToPath(new URL("../", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../../", import.meta.url));

/** The ```ts blocks under `## Relations`. */
function relationsExamples(): string[] {
  const start = README.indexOf("\n## Relations\n");
  const end = README.indexOf("\n## ", start + 1);
  const section = README.slice(start, end < 0 ? undefined : end);
  return [...section.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
}

it("compiles the example of the Relations section against ledger's sources", () => {
  const examples = relationsExamples();
  expect(examples).toHaveLength(1);
  const dir = mkdtempSync(join(PACKAGE, ".readme-check-"));
  try {
    writeFileSync(join(dir, "example.ts"), examples.join("\n"));
    // Inside the package, so that `@types/node` is found; ledger's own compiler options.
    writeFileSync(join(dir, "package.json"), '{ "type": "module" }');
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "es2024",
          lib: ["es2024"],
          module: "nodenext",
          moduleResolution: "nodenext",
          types: ["node"],
          strict: true,
          noUncheckedIndexedAccess: true,
          exactOptionalPropertyTypes: true,
          verbatimModuleSyntax: true,
          isolatedModules: true,
          erasableSyntaxOnly: true,
          skipLibCheck: true,
          noEmit: true,
          paths: { "@nikovirtala/ledger": [join(SRC, "index.ts")] },
        },
        files: ["example.ts"],
      }),
    );
    const tsc = join(
      dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
      "bin/tsc",
    );
    const run = spawnSync(process.execPath, [tsc, "-p", dir], { encoding: "utf8" });
    expect(run.stdout + run.stderr).toBe("");
    expect(run.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
