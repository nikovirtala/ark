import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// ARK-27: ark doesn't depend on @nikovirtala/deployment, nor deployment on ark (ADR-0034). A
// dependency of any kind in package.json, a project reference in a tsconfig, an import of the other
// package's name and a relative import that reaches into the other package's folder each break it,
// in both directions. The test sits here and reads deployment's folder too, so a change in
// packages/deployment runs it (scripts/test-inputs.txt).
// Other ways to reach the other package, such as a `paths` entry in a tsconfig or a `createRequire`
// of its name, don't resolve without a dependency or a reference, which the checks below catch.
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;
const SPECIFIER = /\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g;

type Manifest = Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>> & {
  bundledDependencies?: string[] | boolean;
  bundleDependencies?: string[] | boolean;
};

/** A folder of `other` in a range or a path (`file:../deployment`, `workspace:packages/deployment`). */
const pathTo = (other: string) => new RegExp(`(?:^|[:/])${other}(?:$|/)`);

/** What in `manifest` names `other`: a key or a value of any dependency field. */
export function manifestProblems(manifest: Manifest, other: string): string[] {
  const name = `@nikovirtala/${other}`;
  const out: string[] = [];
  for (const field of DEPENDENCY_FIELDS) {
    for (const [dep, range] of Object.entries(manifest[field] ?? {})) {
      if (dep === name || range.includes(name) || pathTo(other).test(range))
        out.push(`package.json ${field} names ${name}: ${dep}@${range}`);
    }
  }
  for (const field of ["bundledDependencies", "bundleDependencies"] as const) {
    const bundled = manifest[field];
    if (Array.isArray(bundled) && bundled.includes(name))
      out.push(`package.json ${field} names ${name}`);
  }
  return out;
}

/** The project references in a tsconfig's text that point into `other`. */
export function referenceProblems(tsconfig: string, file: string, other: string): string[] {
  return [...tsconfig.matchAll(/"path"\s*:\s*"([^"]+)"/g)]
    .map((m) => m[1] ?? "")
    .filter(
      (path) =>
        pathTo(other).test(path.replace(/^\.\.?\//, "")) || path.includes(`@nikovirtala/${other}`),
    )
    .map((path) => `${file} references ${path}`);
}

/**
 * The imports in `files` (`{ path, text }`, `path` relative to the package `self`) that reach
 * `other`: by its name, or by a relative path that ends in its folder.
 */
export function importProblems(
  files: readonly { readonly path: string; readonly text: string }[],
  self: string,
  other: string,
): string[] {
  const name = `@nikovirtala/${other}`;
  const root = "/packages";
  const out: string[] = [];
  for (const { path, text } of files) {
    for (const m of text.matchAll(SPECIFIER)) {
      const spec = m[1] ?? "";
      if (spec === name || spec.startsWith(`${name}/`)) {
        out.push(`${path} imports ${spec}`);
      } else if (spec.startsWith(".")) {
        const target = posix.resolve(posix.dirname(posix.join(root, self, path)), spec);
        if (target === posix.join(root, other) || target.startsWith(`${posix.join(root, other)}/`))
          out.push(`${path} imports ${spec}, which is in packages/${other}`);
      }
    }
  }
  return out;
}

const packageDir = fileURLToPath(new URL("..", import.meta.url));
// Built from segments: scripts/test-inputs.txt lists packages/deployment/ by hand for this read.
const packagesDir = join(packageDir, "..");
const THIS_FILE = fileURLToPath(import.meta.url);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sourceFiles(join(dir, e.name))
      : /\.(?:ts|mts|cts|js|mjs|cjs)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

/** The two directions, with the number of source files the scan of each must see at least. */
const DIRECTIONS = [
  { self: "ark", other: "deployment", minFiles: 100 },
  { self: "deployment", other: "ark", minFiles: 20 },
] as const;

describe.each(DIRECTIONS)(
  "$self doesn't depend on $other (ARK-27)",
  ({ self, other, minFiles }) => {
    const dir = join(packagesDir, self);

    it("has no dependency of any kind in package.json", () => {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
      expect(manifestProblems(manifest, other)).toEqual([]);
    });

    it("has no project reference in its tsconfig files", () => {
      for (const file of ["tsconfig.json", "tsconfig.test.json"]) {
        expect(referenceProblems(readFileSync(join(dir, file), "utf8"), file, other)).toEqual([]);
      }
    });

    it("has no file that imports the other package or a file of its folder", () => {
      const files = // This file holds the imports it checks for, as text.
        sourceFiles(join(dir, "src"))
          .filter((f) => f !== THIS_FILE)
          .map((f) => ({
            path: relative(dir, f).split(sep).join("/"),
            text: readFileSync(f, "utf8"),
          }));
      // A scan of the wrong folder must not pass for lack of files.
      expect(files.length).toBeGreaterThan(minFiles);
      expect(importProblems(files, self, other)).toEqual([]);
    });
  },
);

describe("the checks catch each way to depend on the other package", () => {
  it("a dependency of every kind, by name, alias or path", () => {
    for (const field of DEPENDENCY_FIELDS) {
      const in_ = (range: string, dep = "alias") => ({ [field]: { [dep]: range } });
      expect(
        manifestProblems(in_("workspace:^", "@nikovirtala/deployment"), "deployment"),
      ).toHaveLength(1);
      expect(manifestProblems(in_("npm:@nikovirtala/deployment@^1"), "deployment")).toHaveLength(1);
      expect(manifestProblems(in_("file:../deployment"), "deployment")).toHaveLength(1);
      expect(manifestProblems(in_("workspace:packages/ark"), "ark")).toHaveLength(1);
      expect(manifestProblems(in_("workspace:^", "@nikovirtala/ledger"), "deployment")).toEqual([]);
      expect(manifestProblems(in_("^1.0.0", "arkive"), "ark")).toEqual([]);
    }
    expect(manifestProblems({ bundledDependencies: ["@nikovirtala/ark"] }, "ark")).toHaveLength(1);
    expect(manifestProblems({}, "ark")).toEqual([]);
  });

  it("a project reference into the other package", () => {
    const refs = (...paths: string[]) =>
      `{ "references": [${paths.map((p) => `{ "path": "${p}" }`)}] }`;
    expect(
      referenceProblems(refs("../ledger", "../deployment"), "t.json", "deployment"),
    ).toHaveLength(1);
    expect(referenceProblems(refs("../ark/tsconfig.test.json"), "t.json", "ark")).toHaveLength(1);
    expect(referenceProblems(refs("../ledger", "./tsconfig.json"), "t.json", "ark")).toEqual([]);
  });

  it("an import by name, with a subpath, or by a relative path", () => {
    const at = (path: string, text: string, self = "ark", other = "deployment") =>
      importProblems([{ path, text }], self, other);
    expect(at("src/a.ts", `import { x } from "@nikovirtala/deployment";`)).toHaveLength(1);
    expect(at("src/a.ts", `await import("@nikovirtala/deployment/cdk");`)).toHaveLength(1);
    expect(at("src/a.ts", `const x = require("@nikovirtala/deployment/testing");`)).toHaveLength(1);
    expect(at("src/a.ts", `export * from "../../deployment/src/index.js";`)).toHaveLength(1);
    expect(
      at("src/kinds/adr/a.ts", `import "${"../".repeat(4)}deployment/dist/index.js";`),
    ).toHaveLength(1);
    expect(
      at("src/a.ts", `import "../../ark/src/kinds/adr/index.js";`, "deployment", "ark"),
    ).toHaveLength(1);
    expect(at("src/a.ts", `import "../../ledger/src/index.js";`)).toEqual([]);
    expect(at("src/a.ts", `import "./deployment.js";`)).toEqual([]);
    expect(at("src/a.ts", `import "@nikovirtala/ledger";`)).toEqual([]);
  });
});
