// Run by setup-lock.mjs in a repository, with one side's own packages: checks every hash that the
// setup's locks (ark-setup.lock and the clone's .git/ark/setup.json) record against the piece it
// stands for, as it is in the work tree now. Prints a JSON list of { lock, id, hash, result } where
// result is "ok", "wrong" or "no such piece".
//
//   node setup-lock-child.mjs <adr package dir> <issues package dir>
//
// The pieces come from ledger's setup code (`toolSetup`), which a tool's package only calls, so the
// check loads ledger as the side has it and no tool entry: the 0.12.0 packages export a library and
// @nikovirtala/ark exports only ./package.json, and this works for both. A tool's log is opened
// with a placeholder kind that has the tool's name and default root; `toolSetup` reads the tool's
// config, root and tree from the log, never its kind.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PACKAGE_DIRS, workspacePath } from "./workspace.mjs";

const [adrDir] = process.argv.slice(2);

/**
 * The entry of ledger as the side has it: the package that the side's package depends on. A
 * package that bundles ledger (@nikovirtala/ark, since ark-package/3.7, in the workspace or
 * installed from its tarball) has no ledger beside it to resolve, so the check uses the
 * workspace's: the same code that the bundle was built from, which the tests that change the
 * bundle on purpose don't touch.
 */
function ledgerEntryOf(packageDir) {
  try {
    return createRequire(join(packageDir, "package.json")).resolve("@nikovirtala/ledger");
  } catch (e) {
    if (e?.code !== "MODULE_NOT_FOUND") throw e;
  }
  const entry = join(
    workspacePath(PACKAGE_DIRS.ledger, { what: "package directory of ledger" }),
    "dist/index.js",
  );
  if (!existsSync(entry)) {
    throw new Error(`${entry} is missing; run \`pnpm build\` first`);
  }
  return entry;
}

const ledger = await import(pathToFileURL(ledgerEntryOf(adrDir)).href);

/** A kind that only names the tool and its default root, enough for `openToolLog`. */
const placeholderKind = (tool) =>
  ledger.defineKind({
    name: tool,
    schema: `${tool}/v1`,
    states: ["open"],
    events: {
      created: ledger.eventType()({ data: { type: "object" }, allowedIn: [], to: "open" }),
    },
    initial: "created",
    reduce: () => ({}),
    project: () => ({}),
    body: "none",
    layout: { bodies: null, events: "events" },
    defaultRoot: ledger.ARK_TOOLS.find((t) => t.tool === tool).defaultRoot,
    options: undefined,
  });

const encoder = new TextEncoder();
const JSON_WIDTH = 100;
/** ledger's own JSON layout (setup's formatJson), which the hash of a merged piece is taken over. */
function formatJson(value, indent = 0) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const pad = " ".repeat(indent);
  const padIn = " ".repeat(indent + 2);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((x) => x === null || typeof x !== "object")) {
      const one = `[${value.map((x) => JSON.stringify(x)).join(", ")}]`;
      if (indent + one.length <= JSON_WIDTH) return one;
    }
    return `[\n${value.map((x) => padIn + formatJson(x, indent + 2)).join(",\n")}\n${pad}]`;
  }
  const keys = Object.keys(value);
  if (keys.length === 0) return "{}";
  return `{\n${keys.map((k) => `${padIn}${JSON.stringify(k)}: ${formatJson(value[k], indent + 2)}`).join(",\n")}\n${pad}}`;
}
const hash = (text) => ledger.bodySha256(encoder.encode(text));
const getPath = (obj, path) =>
  path
    .split(".")
    .reduce((cur, k) => (typeof cur === "object" && cur !== null ? cur[k] : undefined), obj);
const lineKey = (line) => {
  const t = line.trim();
  return t.startsWith("#") ? t : (t.split(/\s+/)[0] ?? "");
};

/** The hash of what the piece owns in the file now, as ledger's setup records it; null when absent. */
function ownedHash(piece, bytes) {
  if (bytes === null) return null;
  const text = bytes.toString("utf8");
  if (piece.ownership.kind === "whole") return ledger.bodySha256(bytes);
  if (piece.ownership.kind === "lines") {
    const have = text === "" ? [] : text.replace(/\n$/, "").split("\n");
    const owned = piece.ownership.lines.flatMap((line) => {
      const found = have.find((h) => h.trim() !== "" && lineKey(h) === lineKey(line));
      return found === undefined ? [] : [found];
    });
    return owned.length === 0 ? null : hash(owned.map((l) => `${l}\n`).join(""));
  }
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  const keys = Object.keys(piece.ownership.entries);
  if (!keys.some((k) => getPath(obj, k) !== undefined)) return null;
  return hash(`${formatJson(Object.fromEntries(keys.map((k) => [k, getPath(obj, k)])))}\n`);
}

const pieces = new Map();
for (const tool of ["adr", "issues"]) {
  let log;
  try {
    log = await ledger.openToolLog({ cwd: process.cwd(), tool, kind: placeholderKind(tool) });
  } catch {
    continue;
  }
  const setup = await ledger.toolSetup(log, {
    tool,
    version: "0.0.0",
    harnesses: ["claude", "kiro"],
  });
  for (const p of ledger.setupPieces(setup)) pieces.set(p.id, p);
}

const out = [];
for (const lock of ["ark-setup.lock", ".git/ark/setup.json"]) {
  let entries;
  try {
    entries = JSON.parse(await readFile(lock, "utf8"));
  } catch {
    continue;
  }
  for (const [id, entry] of Object.entries(entries)) {
    if (typeof entry?.hash !== "string") continue;
    const piece = pieces.get(id);
    if (piece === undefined) {
      out.push({ lock, id, hash: entry.hash, result: "no such piece" });
      continue;
    }
    const bytes = await readFile(piece.file).catch(() => null);
    out.push({
      lock,
      id,
      hash: entry.hash,
      result: ownedHash(piece, bytes) === entry.hash ? "ok" : "wrong",
    });
  }
}
console.log(JSON.stringify(out));
