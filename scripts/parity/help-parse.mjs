// Reads what the tools offer: the lists in a tool's --help text, and the keys of its config.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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
 * Every key that adr or issues reads from its config, from the schemas in the source: the
 * `[section] key` that each tool's config interface documents, ledger's `[setup]` keys and the
 * fields of a `[[sources]]` entry. As `tool:section.key`.
 */
export function configKeys() {
  const src = (path) =>
    readFileSync(fileURLToPath(new URL(`../../packages/${path}`, import.meta.url)), "utf8");
  const keys = new Set();
  for (const tool of ["adr", "issues"]) {
    for (const m of src(`${tool}/src/config.ts`).matchAll(/`\[([a-z_.]+)\] ([a-z_]+)`/g))
      keys.add(`${tool}:${m[1]}.${m[2]}`);
    for (const m of src("ledger/src/surfaces/setup-config.ts").matchAll(/text\("([a-z_]+)"\)/g))
      keys.add(`${tool}:setup.${m[1]}`);
    if (/setup\.pins/.test(src("ledger/src/surfaces/setup-config.ts")))
      keys.add(`${tool}:setup.pins`);
    const sources = src("ledger/src/sources/config.ts");
    const iface = sources.slice(
      sources.indexOf("export interface SourceConfig"),
      sources.indexOf("}", sources.indexOf("export interface SourceConfig")),
    );
    for (const m of iface.matchAll(/readonly ([a-z_]+):/g)) keys.add(`${tool}:sources.${m[1]}`);
  }
  return [...keys].sort();
}
