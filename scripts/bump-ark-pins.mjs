// Bumps ark's own tool pins to the versions a release just published, for the release workflow's
// self-update step (adr:jgdhvxtq, docs/03-setup-v1.md "bootstrapping"). The pins live in ark's own
// configs, the `[setup.pins]` table of docs/adr/adr.toml and docs/issues/issues.toml, from which
// `init --setup` regenerates every pinned file (.mcp.json, .kiro/settings/mcp.json, the committed
// hook scripts) and ark-setup.lock. So this script edits only those two tables, keeping them equal;
// the workflow then rebuilds and reruns `init --setup` to rewrite the rest, and opens a pull
// request (never a push to main).
//
// Input: the publish step's `published-packages` output on $PUBLISHED_PACKAGES, a JSON array like
// [{"name":"@nikovirtala/adr","version":"0.6.0"}, …]. Only @nikovirtala/adr and @nikovirtala/issues
// are pins; other published packages (e.g. ledger) are ignored. A package not in this release keeps
// its current pin. Output (GitHub Actions): `changed=true|false`, so the workflow skips the rerun
// and the PR when nothing moved. Usage: PUBLISHED_PACKAGES='[…]' node scripts/bump-ark-pins.mjs.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** The configs that carry `[setup.pins]`, repo-relative. Each tool reads only its own. */
export const CONFIGS = ["docs/adr/adr.toml", "docs/issues/issues.toml"];

/** Pin name (the tool, as `[setup.pins]` names it) -> published npm package name. */
export const PINS = { adr: "@nikovirtala/adr", issues: "@nikovirtala/issues" };

/** The `[setup.pins]` table of a config: its text, and where it starts and ends in `source`. */
function pinsTable(source) {
  const header = /^\[setup\.pins\][ \t]*$/m.exec(source);
  if (header === null) return null;
  const start = header.index + header[0].length;
  const next = /^\[/m.exec(source.slice(start));
  const end = next === null ? source.length : start + next.index;
  return { start, end, text: source.slice(start, end) };
}

/** The pins a config holds, as `{ adr: "0.8.0", … }`; `null` without a `[setup.pins]` table. */
export function readPins(source) {
  const table = pinsTable(source);
  if (table === null) return null;
  const pins = {};
  for (const m of table.text.matchAll(/^[ \t]*([a-z][a-z0-9-]*)[ \t]*=[ \t]*"([^"]*)"/gm)) {
    pins[m[1]] = m[2];
  }
  return pins;
}

/** `source` with each pin in `versions` set in its `[setup.pins]` table; other lines stay as they are. */
export function writePins(source, versions) {
  const table = pinsTable(source);
  if (table === null) throw new Error("no [setup.pins] table");
  let text = table.text;
  for (const [pin, version] of Object.entries(versions)) {
    const line = new RegExp(`^([ \\t]*${pin}[ \\t]*=[ \\t]*)"[^"]*"`, "m");
    text = line.test(text)
      ? text.replace(line, `$1"${version}"`)
      : `${text.replace(/\n*$/, "\n")}${pin} = "${version}"\n`;
  }
  return source.slice(0, table.start) + text + source.slice(table.end);
}

/**
 * The pins after a release: `current` with each pin whose package is in `published` (the JSON
 * array the publish step reports) set to the published version. `bumped` names what moved.
 */
export function bumpPins(current, published) {
  const versions = new Map();
  for (const entry of published) {
    if (entry && typeof entry.name === "string" && typeof entry.version === "string") {
      versions.set(entry.name, entry.version);
    }
  }
  const next = { ...current };
  const bumped = [];
  for (const [pin, pkg] of Object.entries(PINS)) {
    const version = versions.get(pkg);
    if (version && version !== next[pin]) {
      bumped.push(`${pin} ${next[pin]} -> ${version}`);
      next[pin] = version;
    }
  }
  return { next, bumped };
}

function fail(message) {
  console.error(`bump-ark-pins: ${message}`);
  process.exit(1);
}

function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, `${name}=${value}\n`);
}

function main() {
  const raw = process.env.PUBLISHED_PACKAGES;
  if (!raw || raw.trim() === "")
    fail("PUBLISHED_PACKAGES is empty (expected the publish step's JSON)");

  let published;
  try {
    published = JSON.parse(raw);
  } catch (err) {
    fail(`PUBLISHED_PACKAGES is not valid JSON: ${err.message}`);
  }
  if (!Array.isArray(published)) fail("PUBLISHED_PACKAGES must be a JSON array");

  const sources = CONFIGS.map((file) => ({ file, text: readFileSync(`${root}${file}`, "utf8") }));
  // The first config is the reference; the others are rewritten to the same pins.
  const current = readPins(sources[0].text);
  if (current === null) fail(`could not find [setup.pins] in ${sources[0].file}`);
  for (const s of sources) {
    if (readPins(s.text) === null) fail(`could not find [setup.pins] in ${s.file}`);
  }

  const { next, bumped } = bumpPins(current, published);
  const stale = sources.filter((s) => JSON.stringify(readPins(s.text)) !== JSON.stringify(next));
  if (bumped.length === 0 && stale.length === 0) {
    console.log(
      "bump-ark-pins: no pin changed (published release carries no newer adr/issues pin)",
    );
    setOutput("changed", "false");
    return;
  }
  for (const s of sources) {
    writeFileSync(`${root}${s.file}`, writePins(s.text, next));
    console.log(`bump-ark-pins: edited ${s.file}`);
  }
  if (bumped.length > 0) console.log(`bump-ark-pins: bumped ${bumped.join(", ")}`);
  setOutput("changed", "true");
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
