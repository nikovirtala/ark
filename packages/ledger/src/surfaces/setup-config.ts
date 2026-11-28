import type { ToolConfig } from "../sources/config.js";
import { toolConfigReader } from "./tool-log.js";

/**
 * The `[setup]` table of a tool's config: what makes one repository's agent setup differ from the
 * generic one. Every key is optional, and a repository without the table gets the generic setup.
 * Each tool reads only its own config, so a repository that wants the same value in the shared
 * files whichever tool runs init sets it in each tool's config.
 *
 * ```toml
 * [setup]
 * prepare = "node scripts/git-hooks.mjs install --if-built"
 * note = "Why these scripts look as they do."
 *
 * [setup.pins]
 * adr = "0.8.0"
 * issues = "0.8.0"
 * ```
 */
export interface SetupConfig {
  /** `[setup.pins]`: the exact version each tool is pinned at, overriding the running one. */
  readonly pins: Readonly<Record<string, string>>;
  /** `[setup] prepare`: the `scripts.prepare` init writes; `null` writes none unless asked. */
  readonly prepare: string | null;
  /** `[setup] note`: one line the generated scripts carry in their header comment. */
  readonly note: string | null;
}

const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const TOOL = /^[a-z][a-z0-9-]*$/;

/** The `[setup]` table of `config`; a wrong type or a non-exact pin throws `ConfigError`. */
export function readSetupConfig(
  config: ToolConfig | null,
  file: string | null,
  tool: string,
): SetupConfig {
  if (config === null) return { pins: {}, prepare: null, note: null };
  const reader = toolConfigReader(config, file, tool);
  const setup = reader.table("setup");
  const text = (key: string): string | null => {
    const v = setup[key];
    if (v === undefined) return null;
    if (typeof v !== "string" || v.trim() === "" || /[\r\n]/.test(v)) {
      throw reader.fail(`setup.${key} must be a one-line string`);
    }
    return v;
  };
  const rawPins = setup.pins;
  const pins: Record<string, string> = {};
  if (rawPins !== undefined) {
    if (typeof rawPins !== "object" || rawPins === null || Array.isArray(rawPins)) {
      throw reader.fail("setup.pins must be a table");
    }
    for (const [name, version] of Object.entries(rawPins)) {
      if (!TOOL.test(name)) throw reader.fail(`setup.pins.${name} is not a tool name`);
      if (typeof version !== "string" || !EXACT.test(version)) {
        throw reader.fail(`setup.pins.${name} must be an exact version such as "1.2.3"`);
      }
      pins[name] = version;
    }
  }
  return { pins, prepare: text("prepare"), note: text("note") };
}
