// The checks of scripts/test-packed.mjs on made-up tarballs, installs and loads: each one finds
// what it is there to find, and passes what it should pass. The script itself runs against the real
// package in CI (the `packed` job).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import {
  insideWorkspace,
  installedBins,
  installedCopiesOf,
  isTarball,
  tarballFiles,
} from "./parity/packed.mjs";
import { layoutProblems, loadedProblems, manifestProblems } from "./test-packed.mjs";

const dirs = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "test-packed-test-"));
  dirs.push(d);
  return d;
};
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const file = (path, size = 10) => ({ path, size });
const GOOD = [
  file("package.json"),
  file("README.md"),
  file("LICENSE"),
  file("dist/ark.js"),
  file("dist/ark.js.map"),
  file("dist/cli.js"),
  file("dist/issues-cli.js"),
  file("dist/kind-a1b2c3d4.js"),
];

describe("the layout of the tarball", () => {
  it("passes the bundles, their maps and the package files", () => {
    assert.deepEqual(layoutProblems(GOOD), []);
  });

  it("finds a declaration under dist/types, one by one", () => {
    const found = layoutProblems([
      ...GOOD,
      file("dist/types/index.d.ts"),
      file("dist/types/a/b.d.ts"),
    ]);
    assert.equal(found.length, 2);
    assert.match(found[0], /dist\/types\/index\.d\.ts/);
  });

  it("finds a file that is no bundle, a build info, a source and a bin that is missing", () => {
    assert.equal(layoutProblems([...GOOD, file("dist/test.tsbuildinfo")]).length, 1);
    assert.equal(layoutProblems([...GOOD, file("src/cli.ts")]).length, 1);
    assert.deepEqual(layoutProblems(GOOD.filter((f) => f.path !== "dist/cli.js")), [
      "the tarball lacks dist/cli.js",
    ]);
  });
});

describe("the manifest", () => {
  it("passes the four dependencies of ledger, and finds ledger in any dependency field", () => {
    assert.deepEqual(manifestProblems({ dependencies: { ajv: "^8.20.0", yaml: "^2.9.1" } }), []);
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      assert.equal(manifestProblems({ [field]: { "@nikovirtala/ledger": "0.21.1" } }).length, 1);
    }
  });
});

describe("what a command loaded", () => {
  const clean = {
    urls: [
      "file:///i/node_modules/@nikovirtala/ark/dist/ark.js",
      "file:///i/node_modules/yaml/dist/index.js",
    ],
    sources: [
      "../src/cli.ts",
      "../src/kinds/adr/kind.ts",
      "../src/kinds/adr/cli/mcp.ts",
      "../../ledger/dist/cli.js",
    ],
  };

  it("passes yaml, a kind's loader of its MCP command and ledger's CLI", () => {
    assert.deepEqual(loadedProblems("adr --version", clean), []);
  });

  it("finds the MCP SDK and ajv by URL, one by one", () => {
    const found = loadedProblems("x", {
      ...clean,
      urls: [
        ...clean.urls,
        "file:///i/node_modules/@modelcontextprotocol/server/dist/index.mjs",
        "file:///i/node_modules/ajv/dist/2020.js",
      ],
    });
    assert.equal(found.length, 2);
  });

  it("finds a chunk that holds MCP code by its sources: ledger's, ark's and a kind's", () => {
    for (const source of [
      "../../ledger/dist/mcp.js",
      "../../ledger/src/mcp/server.ts",
      "../src/mcp/server.ts",
      "../src/kinds/issues/mcp/tools.ts",
    ]) {
      assert.equal(
        loadedProblems("x", { ...clean, sources: [...clean.sources, source] }).length,
        1,
        source,
      );
    }
  });
});

describe("the install", () => {
  /** An install with these packages (name → relative folder under node_modules). */
  function install(packages) {
    const dir = temp();
    for (const [name, where] of Object.entries(packages)) {
      const folder = join(dir, "node_modules", where);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
    }
    return dir;
  }

  it("finds no copy of ledger in an install without one", async () => {
    const dir = install({ "@nikovirtala/ark": "@nikovirtala/ark", yaml: "yaml" });
    assert.deepEqual(await installedCopiesOf(dir, "@nikovirtala/ledger"), []);
  });

  it("finds ledger at the top and nested under another package", async () => {
    const top = install({ "@nikovirtala/ledger": "@nikovirtala/ledger" });
    assert.equal((await installedCopiesOf(top, "@nikovirtala/ledger")).length, 1);
    const nested = install({ "@nikovirtala/ledger": "foo/node_modules/@nikovirtala/ledger" });
    assert.equal((await installedCopiesOf(nested, "@nikovirtala/ledger")).length, 1);
    const renamed = install({ "@nikovirtala/ledger": "elsewhere" });
    assert.equal((await installedCopiesOf(renamed, "@nikovirtala/ledger")).length, 1);
  });

  it("finds a folder named for ledger that holds no manifest", async () => {
    const dir = temp();
    mkdirSync(join(dir, "node_modules/@nikovirtala/ledger"), { recursive: true });
    assert.equal((await installedCopiesOf(dir, "@nikovirtala/ledger")).length, 1);
  });

  it("names a bin that is missing", () => {
    assert.throws(() => installedBins(temp()), /\.bin\/ark is missing/);
  });

  it("knows a directory of the workspace from one outside it", () => {
    assert.ok(insideWorkspace(join(process.cwd(), "x"), process.cwd()));
    assert.ok(!insideWorkspace(temp(), process.cwd()));
    assert.ok(!insideWorkspace(`${process.cwd()}-other`, process.cwd()));
  });

  it("tells a tarball from a directory", () => {
    assert.ok(isTarball("a/nikovirtala-ark-0.12.0.tgz"));
    assert.ok(isTarball("a.tar.gz"));
    assert.ok(!isTarball("a/install"));
  });

  it("lists the files of a tarball with their sizes and their sum", async () => {
    const dir = temp();
    mkdirSync(join(dir, "package/dist"), { recursive: true });
    writeFileSync(join(dir, "package/package.json"), "{}");
    writeFileSync(join(dir, "package/dist/ark.js"), "x".repeat(100));
    execFileSync("tar", ["-czf", join(dir, "a.tgz"), "-C", dir, "package"]);
    const { files, unpacked } = await tarballFiles(join(dir, "a.tgz"));
    assert.deepEqual(files.map((f) => f.path).sort(), ["dist/ark.js", "package.json"]);
    assert.equal(unpacked, 102);
  });
});
