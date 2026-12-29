// Normalises what must differ between two runs of the same build, and nothing else: values that
// the run itself made up (ids, event ids, times, commit hashes), the copy's own path, and the
// version a tool prints about itself. A value is "fresh" only when the run created it, so everything
// that was already in the repository is compared as it is.
//
// - Ids and event ids become `<id1>`, `<ulid1>` numbered by first appearance, so the same value
//   twice gives the same placeholder and a link to the wrong record still shows.
// - A git object (a commit, a tree) that the run made is `<commit1:7>` or `<tree1:40>`: its number,
//   and how many characters were printed. An object is the run's own when it isn't in the
//   repository the run started from, whether or not a ref still reaches it (a rebase drops some).
// - A time is replaced only when it lies in the window in which the run ran. Its placeholder keeps
//   the precision and the form of the zone: `<time:0:Z>` is a second in UTC, `<time:3:+00:00>`
//   has milliseconds. A time outside the window (an hour late, a year ahead) stays as it is, so it
//   shows. Times aren't numbered: two events written in one command can fall in one second on
//   one side and in two on the other. Whether an event's own times agree is checked apart
//   (observation.mjs).
// - A version is replaced where a tool writes about itself (`@<version>` in a package spec,
//   `"version": "…"`, `pin=…`, a line of its own) and only if that text isn't in the repository.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const ISO = "\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?(?:Z|[+-]\\d\\d:\\d\\d)";
const STAMP = "\\d{8}T\\d{6}Z";
const ULID = "[0-9A-HJKMNP-TV-Z]{26}";
/** Not after a letter or digit; an escaped \n, \r or \t in JSON text counts as a break. */
const BEFORE = "(?:(?<![0-9A-Za-z\\\\])|(?<=\\\\[nrt]))";
const AFTER = "(?![0-9A-Za-z])";
const shaped = (p) => new RegExp(`${BEFORE}${p}${AFTER}`, "g");
const ISO_RE = shaped(ISO);
const STAMP_RE = shaped(STAMP);
const ULID_RE = shaped(ULID);
/** One pass over a text, longest shapes first; the handler decides what is fresh. */
const TOKEN_RE = new RegExp(
  [
    `(?<iso>${ISO})`,
    `(?<stamp>${STAMP})(?:-(?<tail>[0-9a-z]{4})(?=-))?`,
    `(?<ulid>${ULID})`,
    "(?<date>\\d{4}-\\d\\d-\\d\\d)",
    "(?<word>[0-9A-Za-z]{7,64})",
  ]
    .map((p) => `${BEFORE}(?:${p})${AFTER}`)
    .join("|"),
  "g",
);

/** The time of a compact stamp, 20261228T142717Z, in milliseconds. */
export function stampMs(stamp) {
  const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(stamp);
  return m === null ? Number.NaN : Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** The time in a ULID's first ten characters, in milliseconds. */
export function ulidMs(ulid) {
  let ms = 0;
  for (const c of ulid.slice(0, 10)) ms = ms * 32 + CROCKFORD.indexOf(c);
  return ms;
}

/** What the untouched repository already contains: only values it lacks can be fresh. */
export async function readFacts(repoDir) {
  const facts = {
    iso: new Set(),
    stamp: new Set(),
    ulid: new Set(),
    subject: new Set(),
    text: "",
  };
  const chunks = [];
  async function walk(dir) {
    for (const d of await readdir(dir, { withFileTypes: true })) {
      if (d.name === ".git") continue;
      const path = join(dir, d.name);
      if (d.isDirectory()) {
        await walk(path);
        continue;
      }
      if (!d.isFile()) continue;
      for (const m of d.name.matchAll(STAMP_RE)) facts.stamp.add(m[0]);
      const text = (await readFile(path)).toString("utf8");
      chunks.push(text);
      for (const m of text.matchAll(ISO_RE)) facts.iso.add(m[0]);
      for (const m of text.matchAll(STAMP_RE)) facts.stamp.add(m[0]);
      for (const m of text.matchAll(ULID_RE)) facts.ulid.add(m[0]);
      for (const m of text.matchAll(/^subject: "?([0-9a-z]+)"?$/gm)) facts.subject.add(m[1]);
    }
  }
  await walk(repoDir);
  facts.text = chunks.join("\n");
  return facts;
}

/** Whether YAML's core schema reads this text as a number, so that a serializer must quote it. */
export function yamlReadsAsNumber(text) {
  return /^[-+]?[0-9]+$|^0x[0-9a-f]+$|^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)(e[-+]?[0-9]+)?$/i.test(
    text,
  );
}

/**
 * @param {object} o
 * @param {Awaited<ReturnType<typeof readFacts>>} o.facts
 * @param {Map<string, { sha: string, type: string }>} o.freshObjects  Hex words of the texts that name an object the run made.
 * @param {Iterable<string>} o.freshSubjects  Subjects of the event files this run added.
 * @param {Iterable<string>} o.texts   Every text of the observation (to find fresh dates).
 * @param {[string, string][]} o.paths  [absolute path, placeholder], longest first.
 * @param {Record<string, string>} o.versions  Each tool's version on this side: adr, issues, ledger.
 * @param {string} [o.tool]  The tool of the case, for a version in a text that doesn't name one.
 * @param {{ from: number, to: number }} o.window  The run's own time, in milliseconds.
 * @param {{ hash: string, id: string, result: string }[]} [o.setupChecks]  What setup-lock.mjs
 *   found for each hash of a setup lock: each such hash is replaced by its result.
 */
export function createNormaliser({
  facts,
  freshObjects,
  freshSubjects,
  texts,
  paths,
  versions,
  tool: caseTool,
  window,
  setupChecks,
}) {
  const subjects = new Set(freshSubjects);
  // A draft's file name carries a new id even when the write is refused and nothing is written.
  for (const text of texts) {
    for (const m of text.matchAll(
      /\/([0-9a-z]{8})-[0-9a-z-]*\.md(?![0-9A-Za-z])|\/events\/([0-9a-z]{8})\//g,
    )) {
      const id = m[1] ?? m[2];
      if (!facts.subject.has(id)) subjects.add(id);
    }
  }
  const inWindow = (ms) => ms >= window.from && ms <= window.to;
  const freshDates = new Set();
  for (const text of texts) {
    for (const m of text.matchAll(ISO_RE)) {
      if (!facts.iso.has(m[0]) && inWindow(Date.parse(m[0]))) freshDates.add(m[0].slice(0, 10));
    }
    for (const m of text.matchAll(STAMP_RE)) {
      if (!facts.stamp.has(m[0]) && inWindow(stampMs(m[0]))) {
        freshDates.add(`${m[0].slice(0, 4)}-${m[0].slice(4, 6)}-${m[0].slice(6, 8)}`);
      }
    }
  }

  // What a tool writes about itself, as whole pieces of text: a package spec, a pin, a "version"
  // field, a line of its own. Each tool's version is its own (`<version of adr>`), so a tool that
  // writes another's version where it should write its own shows when the two differ. A piece
  // that is in the repository's own text stays as it is.
  const TOOLS = Object.keys(versions);
  // A version that the repository's config pins (`[setup.pins] adr = "0.12.0"`) is the
  // repository's, not the tool's: a setup writes it whatever tool runs.
  const pinned = new Map();
  for (const m of facts.text.matchAll(/^\[setup\.pins\]$([^[]*)/gm)) {
    for (const p of m[1].matchAll(/^\s*([a-z]+)\s*=\s*"([^"]+)"/gm))
      pinned.set(`${p[1]}@${p[2]}`, true);
  }
  const V = "(\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?)(?![\\d.])";
  const selfVersion = [
    // @nikovirtala/adr@0.12.0, adr@0.12.0
    [
      new RegExp(`(?<![\\w-])(${TOOLS.join("|")})@${V}`, "g"),
      (m) => ({ tool: m[1], version: m[2] }),
    ],
    // adr) pin=0.12.0 ;;
    [
      new RegExp(`(?<![\\w-])(${TOOLS.join("|")})\\) pin=${V}`, "g"),
      (m) => ({ tool: m[1], version: m[2] }),
    ],
    // {"tool":"adr",...,"version":"0.12.0"}
    [
      new RegExp(`"tool":"(${TOOLS.join("|")})"[^\\n]*?"version":"${V}"`, "g"),
      (m) => ({ tool: m[1], version: m[2] }),
    ],
  ];
  const ownVersion = [
    new RegExp(`(?<="version"\\s*:\\s*")${V}(?=")`, "g"),
    new RegExp(`^${V}$`, "gm"),
  ];

  /** One counter and one value → placeholder table per class, in the order of first appearance. */
  const tables = new Map();
  const numbered = (cls, key) => {
    if (!tables.has(cls)) tables.set(cls, new Map());
    const table = tables.get(cls);
    if (!table.has(key)) table.set(key, table.size + 1);
    return `<${cls}${table.get(key)}>`;
  };

  function replaceFresh(text, number, yaml = false) {
    // A YAML value that is a fresh id is quoted when the id reads as a number (`1e234567`), and
    // only then: the quotes go with the id, and in YAML an id that needs them and has none is
    // marked. Other text with the same form, such as a commit's `ADR: <id>`, needs no quotes.
    const unquoted = text.replace(
      /(?<=^[ \t]*(?:[A-Za-z_][\w-]*: |- ))("?)([0-9a-hjkmnp-tv-z]{8})\1$/gm,
      (m, q, id) => {
        if (!subjects.has(id)) return m;
        const needs = yamlReadsAsNumber(id);
        if (needs && q === '"') return id;
        if (needs && q === "" && yaml) return `${id} (unquoted, which YAML reads as a number)`;
        return m;
      },
    );
    return unquoted.replace(TOKEN_RE, (match, ...rest) => {
      const g = rest.at(-1);
      if (g.iso !== undefined) {
        if (facts.iso.has(g.iso) || !inWindow(Date.parse(g.iso))) return match;
        const digits = /\.(\d+)/.exec(g.iso)?.[1].length ?? 0;
        const zone = /(Z|[+-]\d\d:\d\d)$/.exec(g.iso)[1];
        return `<time:${digits}:${zone}>`;
      }
      if (g.stamp !== undefined) {
        if (facts.stamp.has(g.stamp) || !inWindow(stampMs(g.stamp))) return match;
        // The four characters after a fresh stamp are the end of a fresh event id.
        return g.tail === undefined ? "<stamp>" : `<stamp>-${number("tail", g.tail)}`;
      }
      if (g.ulid !== undefined) return facts.ulid.has(g.ulid) ? match : number("ulid", g.ulid);
      if (g.date !== undefined) return freshDates.has(g.date) ? "<date>" : match;
      const w = g.word;
      if (subjects.has(w)) return number("id", w);
      const object = freshObjects.get(w);
      return object === undefined
        ? match
        : number(object.type, object.sha).replace(">", `:${w.length}>`);
    });
  }

  function replaceFixed(text, tool) {
    let out = text;
    if (setupChecks !== undefined) {
      const checked = new Map(
        setupChecks.map((c) => [
          c.hash,
          c.result === "ok" ? "<setup hash ok>" : `<setup hash ${c.result} for ${c.id}>`,
        ]),
      );
      out = out.replace(
        /(?<="hash": ")[0-9a-f]{64}(?=")/g,
        (h) => checked.get(h) ?? (facts.text.includes(h) ? h : "<setup hash of another state>"),
      );
    }
    for (const [path, placeholder] of paths) out = out.split(path).join(placeholder);
    const known = (piece) => facts.text.includes(piece);
    for (const [re, parts] of selfVersion) {
      out = out.replace(re, (...args) => {
        const m = args.slice(0, -2);
        const { tool, version } = parts(m);
        if (versions[tool] !== version || known(m[0]) || pinned.has(`${tool}@${version}`))
          return m[0];
        const at = m[0].lastIndexOf(version);
        return `${m[0].slice(0, at)}<version of ${tool}>${m[0].slice(at + version.length)}`;
      });
    }
    const own = tool ?? caseTool;
    if (own !== undefined && versions[own] !== undefined) {
      for (const re of ownVersion) {
        out = out.replace(re, (v) =>
          v === versions[own] && !known(`\n${v}\n`) && !known(`"${v}"`) ? `<version of ${own}>` : v,
        );
      }
    }
    return out;
  }

  return {
    /** Normalises a text, numbering placeholders by first appearance across all calls. */
    text: (text, tool) => replaceFresh(replaceFixed(text, tool), numbered),
    /** Like `text` for a file's content: a YAML file, and the front matter of a Markdown one, are YAML. */
    content: (path, text) => {
      const fixed = replaceFixed(text);
      if (/\.ya?ml$/.test(path)) return replaceFresh(fixed, numbered, true);
      const front = path.endsWith(".md") ? /^---\n[\s\S]*?\n---\n/.exec(fixed)?.[0] : undefined;
      if (front === undefined) return replaceFresh(fixed, numbered);
      return (
        replaceFresh(front, numbered, true) + replaceFresh(fixed.slice(front.length), numbered)
      );
    },
    /** Like `text` but with every placeholder unnumbered: a sort key that doesn't depend on ids. */
    sortKey: (text) => replaceFresh(replaceFixed(text), (cls) => `<${cls}>`),
  };
}
