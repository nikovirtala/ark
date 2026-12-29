import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/**
 * `scripts/check-changesets.mjs` (ark-package/3.2): from the move of adr into the private package
 * @nikovirtala/ark, `main` releases neither adr nor issues, and a changeset for one of them fails
 * with a message instead of being dropped (Changesets ignores it) or ending in a stack trace.
 */
const SCRIPT = new URL("../../../../scripts/check-changesets.mjs", import.meta.url);
const check = (await import(SCRIPT.href)) as {
  namedPackages(text: string): string[];
  problemsOf(o: {
    changesets: { file: string; text: string }[];
    packages: Map<string, Record<string, unknown>>;
    ignore?: string[];
  }): string[];
};

const changeset = (...names: string[]) =>
  `---\n${names.map((n) => `"${n}": patch`).join("\n")}\n---\n\nSay what changed.\n`;

/** The workspace as it is after the move: ark private, issues on ark, deployment alone. */
const PACKAGES = new Map<string, Record<string, unknown>>([
  ["@nikovirtala/ark", { name: "@nikovirtala/ark", private: true }],
  ["@nikovirtala/ledger", { name: "@nikovirtala/ledger" }],
  ["@nikovirtala/deployment", { name: "@nikovirtala/deployment" }],
  [
    "@nikovirtala/issues",
    {
      name: "@nikovirtala/issues",
      dependencies: { "@nikovirtala/ark": "workspace:^", "@nikovirtala/ledger": "workspace:^" },
    },
  ],
]);
const IGNORE = ["@nikovirtala/issues"];
const problems = (...names: string[]) =>
  check.problemsOf({
    changesets: [{ file: ".changeset/x.md", text: changeset(...names) }],
    packages: PACKAGES,
    ignore: IGNORE,
  });

describe("scripts/check-changesets.mjs", () => {
  it("reads the package names of the front matter", () => {
    expect(check.namedPackages(changeset("@nikovirtala/a", "@nikovirtala/b"))).toEqual([
      "@nikovirtala/a",
      "@nikovirtala/b",
    ]);
    expect(check.namedPackages("---\n---\n\nAn empty changeset.\n")).toEqual([]);
    expect(check.namedPackages("No front matter.\n")).toEqual([]);
  });

  it("passes no changeset, an empty one and a changeset for deployment or ledger", () => {
    expect(check.problemsOf({ changesets: [], packages: PACKAGES, ignore: IGNORE })).toEqual([]);
    expect(
      check.problemsOf({
        changesets: [{ file: ".changeset/empty.md", text: "---\n---\n" }],
        packages: PACKAGES,
        ignore: IGNORE,
      }),
    ).toEqual([]);
    expect(problems("@nikovirtala/deployment")).toEqual([]);
    expect(problems("@nikovirtala/ledger", "@nikovirtala/deployment")).toEqual([]);
  });

  it("refuses adr, which is no workspace package any more, and says where its code is", () => {
    const [one, ...rest] = problems("@nikovirtala/adr");
    expect(rest).toEqual([]);
    expect(one).toContain(".changeset/x.md names @nikovirtala/adr, which main can't release");
    expect(one).toContain("isn't a package of this workspace");
    expect(one).toContain("packages/ark/src/kinds/adr");
    expect(one).toContain("ark-package/6.3");
  });

  it("refuses issues, which depends on the private ark, and the private ark itself", () => {
    expect(problems("@nikovirtala/issues")).toEqual([
      expect.stringContaining(
        "@nikovirtala/issues, which main can't release: @nikovirtala/issues depends on the private package @nikovirtala/ark",
      ),
    ]);
    expect(problems("@nikovirtala/ark")).toEqual([
      expect.stringContaining("@nikovirtala/ark is private"),
    ]);
  });

  it("refuses a package of the ignore list, and every refused package of a mixed changeset", () => {
    const packages = new Map(PACKAGES);
    packages.set("@nikovirtala/other", { name: "@nikovirtala/other" });
    expect(
      check.problemsOf({
        changesets: [{ file: ".changeset/y.md", text: changeset("@nikovirtala/other") }],
        packages,
        ignore: ["@nikovirtala/other"],
      }),
    ).toEqual([expect.stringContaining('is in the "ignore" list of .changeset/config.json')]);
    expect(
      problems("@nikovirtala/deployment", "@nikovirtala/adr", "@nikovirtala/issues"),
    ).toHaveLength(2);
  });

  describe("the command", () => {
    const dirs: string[] = [];
    afterAll(() => {
      for (const d of dirs) rmSync(d, { recursive: true, force: true });
    });

    /** A workspace on disk, and the command's result in it. */
    function inWorkspace(changesets: Record<string, string>) {
      const root = mkdtempSync(join(tmpdir(), "check-changesets-"));
      dirs.push(root);
      mkdirSync(join(root, ".changeset"), { recursive: true });
      writeFileSync(
        join(root, ".changeset/config.json"),
        JSON.stringify({ ignore: IGNORE }, null, 2),
      );
      writeFileSync(join(root, ".changeset/README.md"), "# Changesets\n");
      for (const [file, text] of Object.entries(changesets))
        writeFileSync(join(root, ".changeset", file), text);
      for (const [name, manifest] of PACKAGES) {
        const dir = join(root, "packages", name.replace("@nikovirtala/", ""));
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "package.json"), JSON.stringify(manifest));
      }
      // A folder without a package.json, as packages/adr is after the move.
      mkdirSync(join(root, "packages/adr"), { recursive: true });
      writeFileSync(join(root, "packages/adr/README.md"), "# adr\n");
      return spawnSync(process.execPath, [SCRIPT.pathname, "--root", root], { encoding: "utf8" });
    }

    it("exits 0 without a changeset, and for deployment", () => {
      expect(inWorkspace({}).status).toBe(0);
      expect(inWorkspace({ "a.md": changeset("@nikovirtala/deployment") }).status).toBe(0);
    });

    it("exits 1 for adr and issues and prints each reason on stderr", () => {
      const r = inWorkspace({
        "a.md": changeset("@nikovirtala/adr"),
        "b.md": changeset("@nikovirtala/issues"),
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("check-changesets: .changeset/a.md names @nikovirtala/adr");
      expect(r.stderr).toContain("check-changesets: .changeset/b.md names @nikovirtala/issues");
      expect(r.stdout).toBe("");
    });
  });
});
