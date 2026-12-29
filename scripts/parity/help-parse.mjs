// Reads what the tools offer: the lists in a tool's --help text, and the keys of its config.
import { CONFIG_SCHEMAS, readWorkspaceFile } from "./workspace.mjs";

/** The names in a help text's `Commands:` list, without `help`. */
export function listedCommands(text) {
  const lines = text.split("\n");
  const start = lines.indexOf("Commands:");
  const names = [];
  for (const line of lines.slice(start + 1)) {
    const m = /^ {2}([a-z][\w-]*)\b/.exec(line);
    if (m === null) break;
    if (m[1] !== "help") names.push(m[1]);
  }
  return names;
}

/** The options in a help text's `Options:` section, with their short form when they have one. */
export function listedOptions(text) {
  const out = [];
  let inOptions = false;
  for (const line of text.split("\n")) {
    if (line === "Options:") inOptions = true;
    else if (line === "" || line.endsWith(":")) inOptions = false;
    else if (inOptions) {
      const m = /^ {2}(?:(-[a-zA-Z]), )?(--[a-z][\w-]*)/.exec(line);
      if (m !== null) out.push({ long: m[2], short: m[1] });
    }
  }
  return out;
}

/**
 * Every key that adr or issues reads from its config, from the schemas in the source (their paths
 * are CONFIG_SCHEMAS in workspace.mjs): the
 * `[section] key` that each tool's config interface documents, ledger's `[setup]` keys and the
 * fields of a `[[sources]]` entry. As `tool:section.key`.
 */
export function configKeys() {
  const src = (key) => readWorkspaceFile(CONFIG_SCHEMAS[key]);
  const keys = new Set();
  for (const tool of ["adr", "issues"]) {
    for (const m of src(tool).matchAll(/`\[([a-z_.]+)\] ([a-z_]+)`/g))
      keys.add(`${tool}:${m[1]}.${m[2]}`);
    for (const m of src("setup").matchAll(/text\("([a-z_]+)"\)/g))
      keys.add(`${tool}:setup.${m[1]}`);
    if (/setup\.pins/.test(src("setup"))) keys.add(`${tool}:setup.pins`);
    const sources = src("sources");
    const iface = sources.slice(
      sources.indexOf("export interface SourceConfig"),
      sources.indexOf("}", sources.indexOf("export interface SourceConfig")),
    );
    for (const m of iface.matchAll(/readonly ([a-z_]+):/g)) keys.add(`${tool}:sources.${m[1]}`);
  }
  return [...keys].sort();
}
