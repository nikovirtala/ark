import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseToolConfig } from "../sources/config.js";
import { readSetupConfig } from "./setup-config.js";

/** The release's pin bump (`scripts/bump-ark-pins.mjs`): it edits ark's configs, not code (?61, ?74). */
const SCRIPT = new URL("../../../../scripts/bump-ark-pins.mjs", import.meta.url);
const bump = (await import(SCRIPT.href)) as {
  CONFIGS: string[];
  readPins(source: string): Record<string, string> | null;
  writePins(source: string, versions: Record<string, string>): string;
  bumpPins(
    current: Record<string, string>,
    published: unknown[],
  ): { next: Record<string, string>; bumped: string[] };
};

const CONFIG = `[log]
index = "committed"

[setup]
prepare = "node scripts/git-hooks.mjs install --if-built"

[setup.pins]
# kept comment
adr = "0.8.0"
issues = "0.8.0"

[policy]
auto_commit = true
`;

describe("scripts/bump-ark-pins.mjs", () => {
  it("reads the pins of the [setup.pins] table", () => {
    expect(bump.readPins(CONFIG)).toEqual({ adr: "0.8.0", issues: "0.8.0" });
    expect(bump.readPins("[log]\n")).toBeNull();
  });

  it("moves the pins of the packages a release published, and leaves the others", () => {
    const published = [
      { name: "@nikovirtala/adr", version: "0.9.0" },
      { name: "@nikovirtala/ledger", version: "0.9.0" },
    ];
    const { next, bumped } = bump.bumpPins({ adr: "0.8.0", issues: "0.8.0" }, published);
    expect(next).toEqual({ adr: "0.9.0", issues: "0.8.0" });
    expect(bumped).toEqual(["adr 0.8.0 -> 0.9.0"]);
  });

  it("reports nothing to bump for a release without a newer adr or issues", () => {
    const { bumped } = bump.bumpPins({ adr: "0.8.0", issues: "0.8.0" }, [
      { name: "@nikovirtala/ledger", version: "1.0.0" },
      { name: "@nikovirtala/adr", version: "0.8.0" },
    ]);
    expect(bumped).toEqual([]);
  });

  it("edits only the pin lines, so every other key and comment stays", () => {
    const out = bump.writePins(CONFIG, { adr: "0.9.0", issues: "0.9.1" });
    expect(out).toBe(
      CONFIG.replace('adr = "0.8.0"', 'adr = "0.9.0"').replace(
        'issues = "0.8.0"',
        'issues = "0.9.1"',
      ),
    );
    // The edited config is still one the tools read, with the new pins.
    expect(readSetupConfig(parseToolConfig(out), null, "adr").pins).toEqual({
      adr: "0.9.0",
      issues: "0.9.1",
    });
  });

  it("adds a pin that a table lacks", () => {
    const out = bump.writePins('[setup.pins]\nadr = "0.8.0"\n', { adr: "0.8.0", issues: "0.9.0" });
    expect(out).toBe('[setup.pins]\nadr = "0.8.0"\nissues = "0.9.0"\n');
  });

  it("finds the same pins in ark's own configs, which the tools read for their setup", () => {
    const root = new URL("../", SCRIPT);
    const pins = bump.CONFIGS.map((file) => {
      const text = readFileSync(new URL(file, root), "utf8");
      const setup = readSetupConfig(parseToolConfig(text, { file }), file, "adr");
      expect(bump.readPins(text)).toEqual(setup.pins);
      return setup.pins;
    });
    expect(pins[0]).toEqual(pins[1]);
    expect(Object.keys(pins[0] ?? {}).sort()).toEqual(["adr", "issues"]);
  });
});
