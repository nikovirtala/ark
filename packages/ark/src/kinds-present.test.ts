import { MemoryTree } from "@nikovirtala/ledger";
import { describe, expect, it } from "vitest";
import { KINDS, kindNamed } from "./kinds.js";
import { hasKind, kindsIn } from "./kinds-present.js";

const EVENT = "20261230T101010Z-ab12-opened.yaml";
const adr = KINDS[0];
const issues = KINDS[1];
if (adr === undefined || issues === undefined) throw new Error("expected two kinds");

const names = async (files: Record<string, string>) =>
  (await kindsIn(new MemoryTree(files))).map((k) => k.name);

describe("the list of kinds", () => {
  it("holds adr and issues, in that order, with what each needs to be found and started", () => {
    expect(
      KINDS.map((k) => [k.name, k.defaultRoot, k.configFile, k.initCommand, typeof k.loadCli]),
    ).toEqual([
      ["adr", "docs/adr", "adr.toml", "ark adr init", "function"],
      ["issues", "docs/issues", "issues.toml", "ark issues init", "function"],
    ]);
    expect(kindNamed("issues")).toBe(issues);
    expect(kindNamed("mcp")).toBeUndefined();
  });
});

describe("which kinds a repository has (ARK-18)", () => {
  it("counts the config file at the repository root, whatever its [log] root says", async () => {
    expect(await names({ "adr.toml": '[log]\nroot = "records/adr"\n' })).toEqual(["adr"]);
    expect(await names({ "issues.toml": "" })).toEqual(["issues"]);
  });

  it("counts the config file in the default root", async () => {
    expect(await names({ "docs/adr/adr.toml": "" })).toEqual(["adr"]);
    expect(await names({ "docs/issues/issues.toml": "" })).toEqual(["issues"]);
  });

  it("counts an event file under the default root, without any config", async () => {
    expect(await names({ [`docs/adr/events/abcd1234/${EVENT}`]: "x" })).toEqual(["adr"]);
    expect(await names({ [`docs/issues/events/abcd1234/${EVENT}`]: "x" })).toEqual(["issues"]);
  });

  it("lists the kinds in the order of the list, and only the ones it has", async () => {
    expect(
      await names({
        "docs/issues/issues.toml": "",
        [`docs/adr/events/abcd1234/${EVENT}`]: "x",
      }),
    ).toEqual(["adr", "issues"]);
    expect(await names({ "README.md": "x" })).toEqual([]);
  });

  it("doesn't count what isn't an event or a config", async () => {
    for (const files of [
      { "docs/adr/README.md": "x" },
      { "docs/adr/events/README.md": "x" },
      { "docs/adr/events/abcd1234/notes.txt": "x" },
      // not a subject id, and not directly under a subject
      { [`docs/adr/events/NOT-AN-ID/${EVENT}`]: "x" },
      { [`docs/adr/events/${EVENT}`]: "x" },
      { [`docs/adr/events/abcd1234/deeper/${EVENT}`]: "x" },
      // another kind's folder, and the config file of another folder
      { [`docs/issues/events/abcd1234/${EVENT}`]: "x", "docs/adr/other.toml": "" },
      { "docs/adr/decisions/x.md": "x", "docs/other/adr.toml": "" },
      { "other/adr.toml": "" },
    ]) {
      expect(await hasKind(new MemoryTree(files), adr), JSON.stringify(Object.keys(files))).toBe(
        false,
      );
    }
  });
});
