// Normalises what must differ between two runs of the same build, and nothing else: values that
// the run itself made up (ids, event ids, times, commit hashes), the copy's own path, and the
// version numbers. A value is "fresh" only when the run created it, so everything that was already
// in the repository is compared as it is.
//
// Ids, event ids and commit hashes become a placeholder numbered by first appearance, so the same
// value twice gives the same placeholder and a link to the wrong record still shows. Times don't:
// two events written in one command can fall in one second on one side and two seconds on the
// other, so every fresh time is `<time>`, every fresh event file stamp `<stamp>` and every fresh
// date `<date>`.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const ISO = "\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?Z";
const STAMP = "\\d{8}T\\d{6}Z";
const ULID = "[0-9A-HJKMNP-TV-Z]{26}";
const ISO_RE = new RegExp(`(?<![0-9A-Za-z])${ISO}(?![0-9A-Za-z])`, "g");
const STAMP_RE = new RegExp(`(?<![0-9A-Za-z])${STAMP}(?![0-9A-Za-z])`, "g");
const ULID_RE = new RegExp(`(?<![0-9A-Za-z])${ULID}(?![0-9A-Za-z])`, "g");
/** One pass over a text, longest shapes first; the handler decides what is fresh. */
const TOKEN_RE = new RegExp(
  [
    `(?<iso>${ISO})`,
    `(?<stamp>${STAMP})(?:-(?<tail>[0-9a-z]{4})(?=-))?`,
    `(?<ulid>${ULID})`,
    "(?<date>\\d{4}-\\d\\d-\\d\\d)",
    "(?<word>[0-9A-Za-z]{7,64})",
  ]
    .map((p) => `(?<![0-9A-Za-z])(?:${p})(?![0-9A-Za-z])`)
    .join("|"),
  "g",
);

/** What the untouched repository already contains: only values it lacks can be fresh. */
export async function readFacts(repoDir) {
  const facts = { iso: new Set(), stamp: new Set(), ulid: new Set(), subject: new Set() };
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
      for (const m of text.matchAll(ISO_RE)) facts.iso.add(m[0]);
      for (const m of text.matchAll(STAMP_RE)) facts.stamp.add(m[0]);
      for (const m of text.matchAll(ULID_RE)) facts.ulid.add(m[0]);
      for (const m of text.matchAll(/^subject: ([0-9a-z]+)$/gm)) facts.subject.add(m[1]);
    }
  }
  await walk(repoDir);
  return facts;
}

/**
 * @param {object} o
 * @param {ReturnType<typeof readFacts> extends Promise<infer F> ? F : never} o.facts
 * @param {string[]} o.freshCommits   Ids of the commits this run made.
 * @param {Iterable<string>} o.freshSubjects  Subjects of the event files this run added.
 * @param {Iterable<string>} o.texts   Every text of the observation (to find fresh ULIDs).
 * @param {[string, string][]} o.paths  [absolute path, placeholder], longest first.
 * @param {string[]} o.versions
 */
export function createNormaliser({ facts, freshCommits, freshSubjects, texts, paths, versions }) {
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
  const freshDates = new Set();
  for (const text of texts) {
    for (const m of text.matchAll(ISO_RE)) {
      if (!facts.iso.has(m[0])) freshDates.add(m[0].slice(0, 10));
    }
    for (const m of text.matchAll(STAMP_RE)) {
      if (!facts.stamp.has(m[0])) {
        freshDates.add(`${m[0].slice(0, 4)}-${m[0].slice(4, 6)}-${m[0].slice(6, 8)}`);
      }
    }
  }
  const versionRes = versions.map(
    (v) => new RegExp(`(?<![\\d.])${v.replaceAll(".", "\\.")}(?![\\d.])`, "g"),
  );

  /** One counter and one value → placeholder table per class, in the order of first appearance. */
  const tables = new Map();
  const numbered = (cls, key) => {
    if (!tables.has(cls)) tables.set(cls, new Map());
    const table = tables.get(cls);
    if (!table.has(key)) table.set(key, table.size + 1);
    return `<${cls}${table.get(key)}>`;
  };
  const commitOf = (word) =>
    word.length >= 7 && /^[0-9a-f]+$/.test(word)
      ? freshCommits.find((c) => c.startsWith(word))
      : undefined;

  function replaceFresh(text, number) {
    return text.replace(TOKEN_RE, (match, ...rest) => {
      const g = rest.at(-1);
      if (g.iso !== undefined) return facts.iso.has(g.iso) ? match : "<time>";
      if (g.stamp !== undefined) {
        if (facts.stamp.has(g.stamp)) return match;
        // The four characters after a fresh stamp are the end of a fresh event id.
        return g.tail === undefined ? "<stamp>" : `<stamp>-${number("tail", g.tail)}`;
      }
      if (g.ulid !== undefined) return facts.ulid.has(g.ulid) ? match : number("ulid", g.ulid);
      if (g.date !== undefined) return freshDates.has(g.date) ? "<date>" : match;
      const w = g.word;
      if (subjects.has(w)) return number("id", w);
      const commit = commitOf(w);
      return commit === undefined ? match : number("commit", commit);
    });
  }

  function replaceFixed(text) {
    let out = text;
    for (const [path, placeholder] of paths) out = out.split(path).join(placeholder);
    for (const re of versionRes) out = out.replace(re, "<version>");
    return out;
  }

  return {
    /** Normalises a text, numbering placeholders by first appearance across all calls. */
    text: (text) => replaceFresh(replaceFixed(text), numbered),
    /** Like `text` but with every placeholder unnumbered: a sort key that doesn't depend on ids. */
    sortKey: (text) => replaceFresh(replaceFixed(text), (cls) => `<${cls}>`),
  };
}
